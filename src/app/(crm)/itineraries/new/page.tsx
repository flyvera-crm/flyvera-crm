import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/PageHeader";
import { ItineraryEditor } from "@/components/itineraries/ItineraryEditor";
import { ItinerariesNoAccess } from "@/components/itineraries/ItinerariesNoAccess";
import { getCurrentUser } from "@/lib/auth";
import { canUseItineraries } from "@/lib/data/itineraries";

export const metadata: Metadata = { title: "New itinerary" };

export default async function NewItineraryPage() {
  const user = await getCurrentUser();
  if (!canUseItineraries(user.membership?.role)) return <ItinerariesNoAccess />;
  return (
    <>
      <PageHeader eyebrow="Itinerary Generator" title="New itinerary" description="Enter only what the airline or supplier has given you. Anything left empty shows as “Not provided”." />
      <ItineraryEditor itinerary={null} />
    </>
  );
}
