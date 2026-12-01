"use server";

// Manual itineraries (Itinerary Generator): create and edit. Admins and ticketing agents only (checked here
// and by Row Level Security). Writes only the manual_itineraries table. There is no delete.
import { refresh } from "next/cache";
import type { PostgrestError } from "@supabase/supabase-js";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { canUseItineraries, firstProblem, formFromInput, itineraryRow, validateItinerary } from "@/lib/itinerary-rules";

export type ItineraryResult = { ok: true; message: string; code: string } | { ok: false; message: string };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Saves a new itinerary (itineraryId null) or changes an existing one. */
export async function saveItinerary(itineraryId: unknown, raw: unknown): Promise<ItineraryResult> {
  const user = await getCurrentUser();
  const m = user.membership;
  if (!m || !canUseItineraries(m.role)) return { ok: false, message: "Only admins and ticketing agents create itineraries." };
  if (itineraryId !== null && !(typeof itineraryId === "string" && UUID_RE.test(itineraryId))) {
    return { ok: false, message: "That itinerary couldn't be found." };
  }

  const form = formFromInput(raw);
  const problem = firstProblem(validateItinerary(form));
  if (problem) return { ok: false, message: problem };
  const row = itineraryRow(form);

  const supabase = await createClient();
  const { data, error } = itineraryId
    ? await supabase.from("manual_itineraries").update(row).eq("id", itineraryId).eq("organization_id", m.organizationId).select("code").maybeSingle()
    : await supabase.from("manual_itineraries").insert({ ...row, organization_id: m.organizationId }).select("code").single();
  if (error || !data) return { ok: false, message: friendly(error, itineraryId ? "save this itinerary" : "create this itinerary") };

  refresh();
  const code = data.code as string;
  return { ok: true, code, message: itineraryId ? `${code} saved.` : `${code} created.` };
}

function friendly(error: PostgrestError | null, action: string) {
  if (!error) return "That itinerary couldn't be found.";
  if (/row-level security|permission denied for/i.test(error.message)) return `You don't have permission to ${action}.`;
  if (error.code === "23514") return "Some details weren't accepted. Check them and try again.";
  return `Couldn't ${action}. Try again in a moment.`;
}
