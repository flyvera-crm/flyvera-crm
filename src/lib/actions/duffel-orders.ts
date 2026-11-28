"use server";

// Duffel TEST ORDERS. Server Actions are public endpoints: every input is re-checked here. Order of work:
//   1. the person must be an admin or ticketing agent, and Duffel test mode configured;
//   2. both confirmations must be given: fictional test passengers, and the price the agent reviewed;
//   3. the stored offer is read as the person (Row Level Security), and the test passengers are checked;
//   4. a FRESH price / availability check with Duffel. Expired, unavailable or changed: stop, nothing is
//      ordered (a changed price needs the agent to review and confirm the new price);
//   5. the order is created in Duffel's TEST environment (hold when allowed, otherwise instant from the
//      test balance), then recorded in supplier_test_orders only, without passenger details.
// Nothing here touches bookings, PNR records, tickets or invoices. Passenger details are never logged.
import { refresh } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser, type AppRole } from "@/lib/auth";
import { supplierOfferProblems } from "@/lib/flight-suppliers";
import { createOrder, DuffelError, duffelStatus, getOffer } from "@/lib/suppliers/duffel";
import { duffelErrorMessage, DUFFEL_NAME, mapDuffelOffer, offerView, priceCheck, type OfferRow, type OfferView } from "@/lib/suppliers/duffel-map";
import { orderBody, testOrderRecord, testOrderView, validateTestPassengers, type PassengerErrors, type TestOrderView } from "@/lib/suppliers/duffel-orders";
import { refreshDuffelOffer, storeTestOrder } from "@/lib/suppliers/duffel-store";

export type TestOrderResult =
  | { ok: true; order: TestOrderView }
  | { ok: false; kind: "price_changed"; message: string; offer: OfferView; before: { total: number; currency: string } }
  | { ok: false; kind: "unavailable" | "expired" | "invalid" | "failed"; message: string; errors?: PassengerErrors };

/** Only these roles may create test orders (approved for Phase C). */
const ORDER_ROLES: AppRole[] = ["admin", "ticketing_agent"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OFFER_COLUMNS = "id, search_id, provider, provider_offer_id, validating_carrier, base_amount, tax_amount, total_amount, currency, itinerary, expires_at, fetched_at, fare_brand, refundable, changeable, stops, baggage, fare_rules, test_mode";

/** Logs the status, Duffel's error code and request ID only: Duffel's message could repeat passenger details. */
const logFailure = (stage: string, e: unknown) => {
  const i = e instanceof DuffelError ? e.info : {};
  console.error(`Duffel test order ${stage} failed: status=${i.status ?? "none"} code=${i.code ?? "none"} request_id=${i.requestId ?? "none"}`);
};

export async function createDuffelTestOrder(offerId: unknown, input: unknown, confirmation: unknown): Promise<TestOrderResult> {
  const invalid = (message: string, errors?: PassengerErrors): TestOrderResult => ({ ok: false, kind: "invalid", message, errors });
  if (typeof offerId !== "string" || !UUID_RE.test(offerId)) return invalid("That offer couldn't be found.");

  const user = await getCurrentUser();
  const m = user.membership;
  if (!m || !ORDER_ROLES.includes(m.role)) return invalid("Only an admin or a ticketing agent can create test orders.");
  if (!duffelStatus().ok) return invalid("Duffel test mode isn't configured. Ask your admin.");

  const c = (confirmation && typeof confirmation === "object" ? confirmation : {}) as Record<string, unknown>;
  const accepted = (c.acceptedTotal && typeof c.acceptedTotal === "object" ? c.acceptedTotal : {}) as Record<string, unknown>;
  if (c.fictionalPassengers !== true) return invalid("Confirm that these are fictional test passengers, not real customers.");
  if (c.reviewed !== true || typeof accepted.total !== "number" || typeof accepted.currency !== "string") return invalid("Confirm that you've reviewed the offer and its price.");

  const supabase = await createClient();
  const { data: stored } = await supabase
    .from("flight_offers")
    .select(OFFER_COLUMNS)
    .eq("id", offerId)
    .eq("organization_id", m.organizationId)
    .eq("provider", DUFFEL_NAME)
    .eq("test_mode", true)
    .maybeSingle<OfferRow & { search_id: string }>();
  if (!stored) return invalid("That offer couldn't be found.");
  const { data: earlier } = await supabase.from("supplier_test_orders").select("id").eq("offer_id", stored.id).limit(1).maybeSingle();
  if (earlier) return invalid("A test order already exists for this offer. Search again for a new offer.");

  // Fictional passengers only: names of the saved search's linked lead or customer are refused.
  const { data: search } = await supabase.from("flight_searches").select("id, lead_id, customer_id").eq("id", stored.search_id).maybeSingle();
  if (!search) return invalid("That flight search couldn't be found.");
  const linkedNames: string[] = [];
  if (search.lead_id) {
    const { data } = await supabase.from("leads").select("full_name").eq("id", search.lead_id).maybeSingle();
    if (data?.full_name) linkedNames.push(data.full_name);
  }
  if (search.customer_id) {
    const { data } = await supabase.from("customers").select("first_name, last_name").eq("id", search.customer_id).maybeSingle();
    if (data) linkedNames.push(`${data.first_name} ${data.last_name}`);
  }

  // Fresh price and availability, always.
  const checkedAt = new Date().toISOString();
  let fresh: Record<string, unknown>;
  try {
    fresh = await getOffer(stored.provider_offer_id);
  } catch (e) {
    logFailure("price check", e);
    const i = e instanceof DuffelError ? e.info : {};
    if (i.status === 404 || i.code === "offer_no_longer_available" || i.code === "not_found") {
      return { ok: false, kind: "unavailable", message: "Duffel says this offer is no longer available. Nothing was ordered. Search again." };
    }
    return { ok: false, kind: "failed", message: `${duffelErrorMessage(i)} Nothing was ordered.` };
  }
  const expiresAt = typeof fresh.expires_at === "string" ? fresh.expires_at : null;
  if (expiresAt && Date.parse(expiresAt) <= Date.now()) return { ok: false, kind: "expired", message: "This offer has expired. Nothing was ordered. Search again." };
  const mapped = mapDuffelOffer(fresh, checkedAt);
  const usable = mapped && supplierOfferProblems(mapped.offer).length === 0 ? mapped : null;
  const { outcome, row } = priceCheck(stored, usable, checkedAt);
  if (outcome.kind === "gone" || !row || !usable) return { ok: false, kind: "unavailable", message: `${outcome.kind === "gone" ? outcome.message : "This offer can't be used."} Nothing was ordered.` };
  await refreshDuffelOffer(stored.id, row);
  const latest = offerView({ ...stored, ...row, total_amount: usable.total });

  // The agent approved a price: anything different stops here for review.
  if (Math.abs(usable.total - accepted.total) >= 0.005 || usable.row.currency !== accepted.currency) {
    return {
      ok: false,
      kind: "price_changed",
      message: "The price changed since you reviewed it. Nothing was ordered: check the new price, confirm it and try again.",
      offer: latest,
      before: { total: accepted.total, currency: accepted.currency },
    };
  }
  if (latest.identityDocumentsRequired) {
    return invalid("This test offer needs passport details, which the CRM doesn't collect. Choose another offer.");
  }

  const i = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const checked = validateTestPassengers(
    { passengers: Array.isArray(i.passengers) ? (i.passengers as never[]).slice(0, 9) : [], contact: (i.contact ?? {}) as never },
    latest.passengers,
    { firstDeparture: latest.firstDeparture ?? checkedAt.slice(0, 10), lastDeparture: latest.lastDeparture ?? checkedAt.slice(0, 10), today: checkedAt.slice(0, 10) },
    linkedNames,
  );
  if (!checked.ok) return invalid(checked.errors.form ?? "Some passenger details need attention.", checked.errors);

  const { type, body } = orderBody({
    offerId: stored.provider_offer_id,
    passengers: checked.passengers,
    requiresInstantPayment: latest.payment.requiresInstantPayment !== false,
    totalAmount: typeof fresh.total_amount === "string" ? fresh.total_amount : usable.total.toFixed(2),
    currency: usable.row.currency,
  });

  let order: Record<string, unknown>;
  try {
    order = await createOrder(body);
  } catch (e) {
    logFailure("creation", e);
    const info = e instanceof DuffelError ? e.info : {};
    if (info.code === "offer_no_longer_available") return { ok: false, kind: "unavailable", message: "Duffel says this offer is no longer available. Nothing was ordered. Search again." };
    return { ok: false, kind: "failed", message: `${duffelErrorMessage(info)} Nothing was ordered.` };
  }

  const record = testOrderRecord(order, { organizationId: m.organizationId, searchId: stored.search_id, offerRowId: stored.id, createdBy: user.id, type });
  if (!record) return { ok: false, kind: "failed", message: "Duffel's answer had no test order ID, so nothing was recorded." };
  const saved = await storeTestOrder(record);
  if (!saved.ok) {
    console.error(`Duffel test order created but not recorded: order=${record.provider_order_id}`);
    return { ok: false, kind: "failed", message: `Duffel created test order ${record.provider_order_id}, but the CRM couldn't record it. Ask your admin (the order is in Duffel's test dashboard).` };
  }
  refresh();
  return {
    ok: true,
    order: testOrderView(
      { ...record, id: saved.id, created_at: checkedAt, documents: record.documents, raw: record.raw },
      { names: new Map([[user.id, user.name]]) },
    ),
  };
}
