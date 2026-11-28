"use server";

// Duffel TEST MODE search for a saved flight search. Server Actions are public endpoints: every input is
// re-checked here. Order of work:
//   1. the person's role, and the saved search read as them (Row Level Security decides if they may);
//   2. the search is logged through claim_supplier_search() as them: the database checks access again
//      and enforces 100 supplier searches per person per day (migration 26);
//   3. Duffel is asked (test mode only, see src/lib/suppliers/duffel.ts);
//   4. the offers Duffel returned are checked and stored by the supplier connection (service role).
// checkDuffelOffer asks Duffel for the latest version of one stored offer (price and availability now)
// and refreshes it the same way. Nothing is booked here. Offers are Duffel test data and are always labelled as such.
import { refresh } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser, type AppRole } from "@/lib/auth";
import { createOfferRequest, DuffelError, duffelStatus, getOffer } from "@/lib/suppliers/duffel";
import {
  duffelErrorLog,
  duffelErrorMessage,
  DUFFEL_NAME,
  mapDuffelOffer,
  offerRequestFromSearch,
  offerView,
  priceCheck,
  type OfferRow,
  type OfferView,
  type PriceCheckOutcome,
} from "@/lib/suppliers/duffel-map";
import { finishSupplierSearch, refreshDuffelOffer, storeDuffelOffers } from "@/lib/suppliers/duffel-store";
import { supplierOfferProblems } from "@/lib/flight-suppliers";

export type DuffelSearchInfo = { searchedAt: string; status: string; offerCount: number | null; error: string | null };
export type DuffelOffersResult =
  | { ok: true; offers: OfferView[]; search: DuffelSearchInfo | null; notSent?: string[]; skipped?: number }
  | { ok: false; message: string };

const ALLOWED: AppRole[] = ["admin", "sales_manager", "sales_agent", "ticketing_agent"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OFFER_COLUMNS = "id, provider, provider_offer_id, validating_carrier, base_amount, tax_amount, total_amount, currency, itinerary, expires_at, fetched_at, fare_brand, refundable, changeable, stops, baggage, fare_rules, test_mode";

async function context() {
  const user = await getCurrentUser();
  const m = user.membership;
  if (!m) return { message: "Your login isn't linked to an agency yet. Ask your admin." } as const;
  if (!ALLOWED.includes(m.role)) return { message: "Your role can't search flight suppliers." } as const;
  const status = duffelStatus();
  if (!status.ok) return { message: "Duffel test mode isn't configured. Ask your admin." } as const;
  return { user, orgId: m.organizationId, supabase: await createClient() } as const;
}

const ageList = (v: unknown) => (Array.isArray(v) ? v.slice(0, 9).map((a) => (typeof a === "number" ? a : typeof a === "string" && /^\d{1,2}$/.test(a) ? Number(a) : NaN)) : []);

export async function searchDuffelOffers(searchId: unknown, ages: unknown): Promise<DuffelOffersResult> {
  if (typeof searchId !== "string" || !UUID_RE.test(searchId)) return { ok: false, message: "That flight search couldn't be found." };
  const ctx = await context();
  if ("message" in ctx) return { ok: false, message: ctx.message! };
  const { orgId, supabase } = ctx;

  const { data: search } = await supabase
    .from("flight_searches")
    .select("id, origin, destination, depart_on, return_on, adults, children, infants, cabin, request")
    .eq("id", searchId)
    .eq("organization_id", orgId)
    .maybeSingle();
  if (!search) return { ok: false, message: "That flight search couldn't be found." };

  const a = (ages && typeof ages === "object" ? ages : {}) as Record<string, unknown>;
  const today = new Date().toISOString().slice(0, 10);
  const built = offerRequestFromSearch(search, { children: ageList(a.children), infants: ageList(a.infants) }, today);
  if (!built.ok) return { ok: false, message: built.problem };

  const { data: claimed, error: claimError } = await supabase.rpc("claim_supplier_search", { p_search_id: searchId, p_provider: DUFFEL_NAME });
  if (claimError || typeof claimed !== "string") {
    return { ok: false, message: claimError?.code === "P0001" ? claimError.message : "The search couldn't be logged, so Duffel wasn't asked. Try again." };
  }

  let data: Record<string, unknown>;
  try {
    data = await createOfferRequest(built.body);
  } catch (e) {
    const info = e instanceof DuffelError ? e.info : {};
    console.error("Duffel search failed:", duffelErrorLog(info));
    const message = duffelErrorMessage(info);
    await finishSupplierSearch(claimed, { status: "Failed", error: message });
    return { ok: false, message };
  }

  const fetchedAt = new Date().toISOString();
  const providerRequestId = typeof data.id === "string" ? data.id.slice(0, 200) : null;
  const mapped = (Array.isArray(data.offers) ? data.offers : []).map((o) => mapDuffelOffer(o, fetchedAt)).filter((m) => m !== null);
  const stored = await storeDuffelOffers({ organizationId: orgId, searchId, supplierRequestId: claimed, providerRequestId, offers: mapped });
  if (!stored.ok) {
    await finishSupplierSearch(claimed, { status: "Failed", providerRequestId, error: "Offers couldn't be stored." });
    return { ok: false, message: "Duffel answered, but the offers couldn't be stored. Ask your admin to check the server setup." };
  }
  await finishSupplierSearch(claimed, { status: "Completed", providerRequestId, offerCount: stored.stored });
  refresh();

  const listed = await listDuffelOffers(searchId);
  return listed.ok ? { ...listed, notSent: built.notSent, skipped: stored.skipped + Math.max(0, (Array.isArray(data.offers) ? data.offers.length : 0) - mapped.length) } : listed;
}

/** The offers of the latest Duffel search for this saved search, cheapest first (read as the signed-in user). */
export async function listDuffelOffers(searchId: unknown): Promise<DuffelOffersResult> {
  if (typeof searchId !== "string" || !UUID_RE.test(searchId)) return { ok: false, message: "That flight search couldn't be found." };
  const user = await getCurrentUser();
  const m = user.membership;
  if (!m || !ALLOWED.includes(m.role)) return { ok: false, message: "Your role can't see flight supplier offers." };
  const supabase = await createClient();

  const { data: last } = await supabase
    .from("supplier_search_requests")
    .select("id, created_at, status, offer_count, error")
    .eq("search_id", searchId)
    .eq("organization_id", m.organizationId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!last) return { ok: true, offers: [], search: null };
  const search: DuffelSearchInfo = { searchedAt: last.created_at, status: last.status, offerCount: last.offer_count, error: last.error };
  if (last.status !== "Completed") return { ok: true, offers: [], search };

  const { data: rows } = await supabase
    .from("flight_offers")
    .select(OFFER_COLUMNS)
    .eq("search_id", searchId)
    .eq("supplier_request_id", last.id)
    .eq("provider", DUFFEL_NAME)
    .order("total_amount", { ascending: true })
    .limit(50);
  return { ok: true, offers: ((rows ?? []) as OfferRow[]).map(offerView), search };
}

export type PriceCheckResult = { ok: true; outcome: PriceCheckOutcome; offer: OfferView | null; checkedAt: string } | { ok: false; message: string };

/**
 * The latest price and availability of one stored Duffel test offer. Duffel's own caveat applies: a
 * successful check doesn't guarantee the offer at booking time, so booking always checks again.
 */
export async function checkDuffelOffer(offerId: unknown): Promise<PriceCheckResult> {
  if (typeof offerId !== "string" || !UUID_RE.test(offerId)) return { ok: false, message: "That offer couldn't be found." };
  const ctx = await context();
  if ("message" in ctx) return { ok: false, message: ctx.message! };
  const { orgId, supabase } = ctx;

  const { data: stored } = await supabase
    .from("flight_offers")
    .select(OFFER_COLUMNS)
    .eq("id", offerId)
    .eq("organization_id", orgId)
    .eq("provider", DUFFEL_NAME)
    .eq("test_mode", true)
    .maybeSingle<OfferRow>();
  if (!stored) return { ok: false, message: "That offer couldn't be found." };

  const checkedAt = new Date().toISOString();
  let fresh: Record<string, unknown>;
  try {
    fresh = await getOffer(stored.provider_offer_id);
  } catch (e) {
    const info = e instanceof DuffelError ? e.info : {};
    console.error("Duffel price check failed:", duffelErrorLog(info));
    if (info.status === 404 || info.code === "offer_no_longer_available" || info.code === "not_found") {
      return { ok: true, outcome: { kind: "gone", message: "Duffel says this offer is no longer available. Search again." }, offer: offerView(stored), checkedAt };
    }
    return { ok: false, message: duffelErrorMessage(info) };
  }

  const mapped = mapDuffelOffer(fresh, checkedAt);
  const usable = mapped && supplierOfferProblems(mapped.offer).length === 0 ? mapped : null;
  const { outcome, row } = priceCheck(stored, usable, checkedAt);
  if (!row) return { ok: true, outcome, offer: offerView(stored), checkedAt };
  if (!(await refreshDuffelOffer(stored.id, row))) return { ok: false, message: "Duffel answered, but the offer couldn't be updated. Ask your admin to check the server setup." };
  return { ok: true, outcome, offer: offerView({ ...stored, ...row, total_amount: row.base_amount + row.tax_amount }), checkedAt };
}
