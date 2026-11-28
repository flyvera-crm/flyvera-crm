// Duffel TEST orders for the Flights page. Read as the signed-in user (Row Level Security: readable with the
// flight search, migration 26) and shown to the roles that may create them: admins and ticketing agents.
// Read-only. These are never bookings, PNRs or tickets.
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser, type AppRole } from "@/lib/auth";
import { testOrderView, type TestOrderRow, type TestOrderView } from "@/lib/suppliers/duffel-orders";

export const TEST_ORDER_ROLES: AppRole[] = ["admin", "ticketing_agent"];

export const getTestOrders = cache(async (): Promise<{ allowed: boolean; orders: TestOrderView[] }> => {
  const user = await getCurrentUser();
  const m = user.membership;
  if (!m || !TEST_ORDER_ROLES.includes(m.role)) return { allowed: false, orders: [] };
  const supabase = await createClient();
  const { data } = await supabase
    .from("supplier_test_orders")
    .select("id, provider_order_id, order_type, status, booking_reference, documents, total_amount, currency, test_mode, raw, created_at, created_by, search_id, offer_id")
    .eq("organization_id", m.organizationId)
    .eq("test_mode", true)
    .order("created_at", { ascending: false })
    .limit(50);
  const rows = (data ?? []) as TestOrderRow[];
  if (!rows.length) return { allowed: true, orders: [] };

  const searchIds = [...new Set(rows.map((r) => r.search_id))];
  const creatorIds = [...new Set(rows.map((r) => r.created_by).filter((x): x is string => !!x))];
  const [{ data: searches }, { data: profiles }] = await Promise.all([
    supabase.from("flight_searches").select("id, origin, destination, depart_on, return_on").in("id", searchIds),
    creatorIds.length ? supabase.from("profiles").select("id, full_name, display_name").in("id", creatorIds) : Promise.resolve({ data: [] as never[] }),
  ]);
  const routes = new Map(
    ((searches ?? []) as { id: string; origin: string; destination: string; depart_on: string; return_on: string | null }[]).map((s) => [
      s.id,
      `${s.origin} ${s.return_on ? "⇄" : "→"} ${s.destination}, ${s.depart_on}${s.return_on ? ` – ${s.return_on}` : ""}`,
    ]),
  );
  const names = new Map<string, string>();
  for (const p of (profiles ?? []) as { id: string; full_name: string | null; display_name: string | null }[]) names.set(p.id, p.display_name?.trim() || p.full_name?.trim() || "Unnamed colleague");
  if (!names.get(user.id) || names.get(user.id) === "Unnamed colleague") names.set(user.id, user.name);
  return { allowed: true, orders: rows.map((r) => testOrderView(r, { names, route: routes.get(r.search_id) ?? "Saved search not visible" })) };
});
