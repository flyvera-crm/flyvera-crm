import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/ui/PageHeader";
import { Icon } from "@/components/icons";
import { ItinerariesList } from "@/components/itineraries/ItinerariesList";
import { ItinerariesNoAccess } from "@/components/itineraries/ItinerariesNoAccess";
import { getItineraries } from "@/lib/data/itineraries";

export const metadata: Metadata = { title: "Itinerary Generator" };

// Manual itineraries: separate from quotations, bookings, tickets, invoices and Duffel test orders.
export default async function ItinerariesPage() {
  const itineraries = await getItineraries();
  if (!itineraries) return <ItinerariesNoAccess />;
  return (
    <>
      <PageHeader
        eyebrow="Operations"
        title="Itinerary Generator"
        description="Type a passenger's flights by hand and download a Flyvera-branded itinerary PDF. Proposed until the airline confirms."
        actions={
          <Link
            href="/itineraries/new"
            className="flex items-center gap-2 rounded-xl bg-navy-900 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-navy-800"
          >
            <Icon name="plus" size={16} className="text-gold-300" /> New itinerary
          </Link>
        }
      />
      <ItinerariesList itineraries={itineraries} />
    </>
  );
}
