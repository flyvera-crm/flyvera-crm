// Manual itineraries (Itinerary Generator) from Supabase. Server-side only. Reads only the
// manual_itineraries table (plus team names): never bookings, quotations, invoices, tickets, PNR records
// or supplier test orders. Row Level Security limits it to admins and ticketing agents as well.
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth";
import { agentName, getTeam } from "@/lib/data/team";
import { canUseItineraries, ITINERARY_CODE_RE, ITINERARY_COLUMNS, mapItinerary, type ItineraryRow, type ManualItinerary } from "@/lib/itinerary-rules";

export { canUseItineraries, ITINERARY_CODE_RE, ITINERARY_ROLES } from "@/lib/itinerary-rules";

async function context() {
  const user = await getCurrentUser();
  const m = user.membership;
  if (!m || !canUseItineraries(m.role)) return null;
  return { supabase: await createClient(), orgId: m.organizationId };
}

async function namer() {
  const team = await getTeam();
  return (id: string | null) => (id ? agentName(team, id) : null);
}

/** Every itinerary in the agency, newest first; null when this role doesn't use itineraries. Cached per request. */
export const getItineraries = cache(async (): Promise<ManualItinerary[] | null> => {
  const ctx = await context();
  if (!ctx) return null;
  const [res, nameOf] = await Promise.all([
    ctx.supabase
      .from("manual_itineraries")
      .select(ITINERARY_COLUMNS)
      .eq("organization_id", ctx.orgId)
      .order("created_at", { ascending: false })
      .limit(1000)
      .overrideTypes<ItineraryRow[], { merge: false }>(),
    namer(),
  ]);
  if (res.error) throw new Error(`Couldn't load itineraries: ${res.error.message}`);
  return (res.data ?? []).map((row) => mapItinerary(row, nameOf));
});

/** One itinerary by its code (IT-5001), or null when it doesn't exist or this role can't see it. Cached per request. */
export const getItinerary = cache(async (code: string): Promise<ManualItinerary | null> => {
  if (!ITINERARY_CODE_RE.test(code)) return null;
  const ctx = await context();
  if (!ctx) return null;
  const [{ data }, nameOf] = await Promise.all([
    ctx.supabase
      .from("manual_itineraries")
      .select(ITINERARY_COLUMNS)
      .eq("organization_id", ctx.orgId)
      .eq("code", code)
      .maybeSingle<ItineraryRow>(),
    namer(),
  ]);
  return data ? mapItinerary(data, nameOf) : null;
});
