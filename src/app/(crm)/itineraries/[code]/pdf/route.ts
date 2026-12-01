import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { canUseItineraries, getItinerary, ITINERARY_CODE_RE } from "@/lib/data/itineraries";
import { itineraryPdf } from "@/lib/itinerary-pdf";

// GET /itineraries/<code>/pdf → the itinerary PDF (download). ?view=1 opens it in the browser (preview).
// Signed-in admins and ticketing agents only (src/proxy.ts sends logged-out visitors to /login); read as the
// signed-in user, so Row Level Security has the final say. Reads only manual_itineraries. Nothing is written.
const plain = (status: number, body: string) =>
  new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" } });

export async function GET(req: NextRequest, ctx: RouteContext<"/itineraries/[code]/pdf">) {
  const { code } = await ctx.params;
  if (!ITINERARY_CODE_RE.test(code)) return plain(404, "Itinerary not found.");
  const user = await getCurrentUser();
  if (!canUseItineraries(user.membership?.role)) return plain(403, "Only admins and ticketing agents can open itineraries.");
  const it = await getItinerary(code);
  if (!it) return plain(404, "Itinerary not found.");

  const { bytes } = await itineraryPdf(it, new Date().toISOString().slice(0, 10));
  const label = it.status === "Confirmed" ? "" : "-PROPOSED";
  const disposition = req.nextUrl.searchParams.get("view") === "1" ? "inline" : "attachment";
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${disposition}; filename="FLYVERA-itinerary-${it.code}${label}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
