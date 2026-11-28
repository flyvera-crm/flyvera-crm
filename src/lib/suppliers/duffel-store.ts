// Stores what Duffel returned. SERVER ONLY. This is the supplier connection of migration 24: the only code
// that writes flight offers, through the service-role client, and only after the caller's access to the
// saved search was checked as the signed-in user (claim_supplier_search, migration 26).
// Every offer passes supplierOfferProblems() first; test mode is required (the database also refuses a
// live Duffel offer).
import { createAdminClient } from "@/lib/supabase/admin";
import { supplierOfferProblems } from "@/lib/flight-suppliers";
import { MAX_STORED_OFFERS, type MappedOffer } from "@/lib/suppliers/duffel-map";

export async function storeDuffelOffers(args: {
  organizationId: string;
  searchId: string;
  supplierRequestId: string;
  providerRequestId: string | null;
  offers: MappedOffer[];
}): Promise<{ ok: true; stored: number; skipped: number } | { ok: false }> {
  if (typeof window !== "undefined") throw new Error("Offers can only be stored on the server.");
  const admin = createAdminClient();
  if (!admin) return { ok: false };

  const valid = args.offers.filter((m) => m.row.test_mode && supplierOfferProblems(m.offer).length === 0);
  const kept = [...valid].sort((a, b) => a.total - b.total).slice(0, MAX_STORED_OFFERS);
  if (kept.length) {
    const { error } = await admin.from("flight_offers").insert(
      kept.map((m) => ({
        ...m.row,
        organization_id: args.organizationId,
        search_id: args.searchId,
        supplier_request_id: args.supplierRequestId,
        provider_request_id: args.providerRequestId,
      })),
    );
    if (error) return { ok: false };
  }
  return { ok: true, stored: kept.length, skipped: args.offers.length - kept.length };
}

/** Records how a supplier search ended (the row was created by claim_supplier_search as the agent). */
export async function finishSupplierSearch(id: string, outcome: { status: "Completed" | "Failed"; providerRequestId?: string | null; offerCount?: number; error?: string }) {
  const admin = createAdminClient();
  if (!admin) return;
  await admin
    .from("supplier_search_requests")
    .update({
      status: outcome.status,
      provider_request_id: outcome.providerRequestId ?? null,
      offer_count: outcome.offerCount ?? null,
      error: outcome.error?.slice(0, 300) ?? null,
      completed_at: new Date().toISOString(),
    })
    .eq("id", id);
}

/** Replaces a stored test offer with Duffel's latest version of it (price check). */
export async function refreshDuffelOffer(rowId: string, row: MappedOffer["row"]): Promise<boolean> {
  if (typeof window !== "undefined") throw new Error("Offers can only be stored on the server.");
  const admin = createAdminClient();
  if (!admin || !row.test_mode) return false;
  const { provider: _p, provider_offer_id: _id, test_mode: _t, ...changes } = row;
  void _p;
  void _id;
  void _t;
  const { error } = await admin.from("flight_offers").update(changes).eq("id", rowId).eq("provider", "Duffel").eq("test_mode", true);
  return !error;
}

/** Records a Duffel TEST order. Passenger details were already removed (sanitizeOrder). */
export async function storeTestOrder(record: Record<string, unknown> & { test_mode: boolean }): Promise<{ ok: true; id: string } | { ok: false }> {
  if (typeof window !== "undefined") throw new Error("Test orders can only be stored on the server.");
  const admin = createAdminClient();
  if (!admin || record.test_mode !== true) return { ok: false };
  const { data, error } = await admin.from("supplier_test_orders").insert(record).select("id").single();
  return error || !data ? { ok: false } : { ok: true, id: data.id as string };
}
