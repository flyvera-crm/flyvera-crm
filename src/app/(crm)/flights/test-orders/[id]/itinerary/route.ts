import type { NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth";
import { TEST_ORDER_ROLES } from "@/lib/data/duffel-test-orders";
import { itineraryEligible, sampleItinerary, type StoredOffer, type StoredTestOrder } from "@/lib/sample-itinerary";
import { sampleItineraryPdf } from "@/lib/sample-itinerary-pdf";

// GET /flights/test-orders/<id>/itinerary → the SAMPLE itinerary PDF of a Duffel TEST order.
// Signed-in admins and ticketing agents only (src/proxy.ts sends logged-out visitors to /login). Read as the
// signed-in user, so Row Level Security has the final say. Only supplier_test_orders and its flight_offers row
// are read: never bookings, tickets, PNR records, payments or invoices. Nothing is written.
// ?view=1 opens it in the browser instead of downloading it.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const plain = (status: number, body: string) => new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" } });

export async function GET(req: NextRequest, ctx: RouteContext<"/flights/test-orders/[id]/itinerary">) {
  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return plain(404, "Test order not found.");
  const user = await getCurrentUser();
  const m = user.membership;
  if (!m || !TEST_ORDER_ROLES.includes(m.role)) return plain(403, "Only an admin or a ticketing agent can open sample itineraries.");

  const supabase = await createClient();
  const { data: order } = await supabase
    .from("supplier_test_orders")
    .select("id, provider, provider_order_id, order_type, status, total_amount, currency, test_mode, raw, created_at, offer_id")
    .eq("id", id)
    .eq("organization_id", m.organizationId)
    .eq("test_mode", true)
    .eq("provider", "Duffel")
    .maybeSingle<StoredTestOrder & { offer_id: string | null }>();
  if (!order || !itineraryEligible(order)) return plain(404, "No sample itinerary is available for this test order.");

  const { data: offer } = order.offer_id
    ? await supabase.from("flight_offers").select("itinerary, baggage, fare_rules, base_amount, tax_amount, currency").eq("id", order.offer_id).eq("test_mode", true).maybeSingle<NonNullable<StoredOffer>>()
    : { data: null };

  const { bytes } = await sampleItineraryPdf(sampleItinerary(order, offer ?? null), new Date().toISOString().slice(0, 10));
  const ref = order.provider_order_id.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
  const disposition = req.nextUrl.searchParams.get("view") === "1" ? "inline" : "attachment";
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${disposition}; filename="FLYVERA-SAMPLE-itinerary-NOT-VALID-FOR-TRAVEL-${ref}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
