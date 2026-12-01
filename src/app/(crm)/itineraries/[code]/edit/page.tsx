import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui/PageHeader";
import { ItineraryEditor } from "@/components/itineraries/ItineraryEditor";
import { ItinerariesNoAccess } from "@/components/itineraries/ItinerariesNoAccess";
import { getCurrentUser } from "@/lib/auth";
import { canUseItineraries, getItinerary, ITINERARY_CODE_RE } from "@/lib/data/itineraries";

export async function generateMetadata({ params }: PageProps<"/itineraries/[code]/edit">): Promise<Metadata> {
  const { code } = await params;
  return { title: `Edit ${code}` };
}

export default async function EditItineraryPage({ params }: PageProps<"/itineraries/[code]/edit">) {
  const { code } = await params;
  if (!ITINERARY_CODE_RE.test(code)) notFound();
  const user = await getCurrentUser();
  if (!canUseItineraries(user.membership?.role)) return <ItinerariesNoAccess />;
  const itinerary = await getItinerary(code);
  if (!itinerary) notFound();
  return (
    <>
      <PageHeader eyebrow="Itinerary Generator" title={`Edit ${itinerary.code}`} description={itinerary.passengerName} />
      <ItineraryEditor itinerary={itinerary} />
    </>
  );
}
