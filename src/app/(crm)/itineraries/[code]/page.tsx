import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui/PageHeader";
import { Icon } from "@/components/icons";
import { ItineraryView } from "@/components/itineraries/ItineraryView";
import { ItinerariesNoAccess } from "@/components/itineraries/ItinerariesNoAccess";
import { getCurrentUser } from "@/lib/auth";
import { canUseItineraries, getItinerary, ITINERARY_CODE_RE } from "@/lib/data/itineraries";
import { formatDate } from "@/lib/format";

export async function generateMetadata({ params }: PageProps<"/itineraries/[code]">): Promise<Metadata> {
  const { code } = await params;
  return { title: `Itinerary ${code}` };
}

export default async function ItineraryPage({ params }: PageProps<"/itineraries/[code]">) {
  const { code } = await params;
  if (!ITINERARY_CODE_RE.test(code)) notFound();
  const user = await getCurrentUser();
  if (!canUseItineraries(user.membership?.role)) return <ItinerariesNoAccess />;
  const it = await getItinerary(code);
  if (!it) notFound();

  const button = "flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold shadow-sm";
  return (
    <>
      <PageHeader
        eyebrow="Itinerary Generator"
        title={`${it.code} · ${it.passengerName}`}
        description={`Created ${formatDate(it.createdAt.slice(0, 10))}${it.createdByName ? ` by ${it.createdByName}` : ""} · last changed ${formatDate(it.updatedAt.slice(0, 10))}${it.updatedByName ? ` by ${it.updatedByName}` : ""}`}
        actions={
          <>
            <Link href={`/itineraries/${it.code}/edit`} className={`${button} border border-navy-100 bg-white text-navy-700 hover:bg-navy-50`}>
              Edit
            </Link>
            <a href={`/itineraries/${it.code}/pdf?view=1`} target="_blank" rel="noopener" className={`${button} border border-navy-100 bg-white text-navy-700 hover:bg-navy-50`}>
              <Icon name="document" size={16} /> Preview PDF
            </a>
            <a href={`/itineraries/${it.code}/pdf`} download className={`${button} bg-navy-900 text-white hover:bg-navy-800`}>
              <Icon name="arrowDown" size={16} className="text-gold-300" /> Download PDF
            </a>
          </>
        }
      />
      <div className="mx-auto max-w-4xl">
        <ItineraryView it={it} />
      </div>
    </>
  );
}
