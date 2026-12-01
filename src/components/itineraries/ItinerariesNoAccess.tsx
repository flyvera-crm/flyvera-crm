import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { Icon } from "@/components/icons";

/** Shown to roles that don't work with manual itineraries (everyone except admins and ticketing agents). */
export function ItinerariesNoAccess() {
  return (
    <>
      <PageHeader eyebrow="Operations" title="Itinerary Generator" description="Flyvera-branded flight itineraries, typed in by hand." />
      <Card className="flex flex-col items-center px-6 py-16 text-center">
        <div className="grid size-14 place-items-center rounded-2xl bg-navy-50 text-navy-400">
          <Icon name="route" size={24} />
        </div>
        <p className="mt-4 font-semibold text-navy-900">Itineraries aren&apos;t part of your role</p>
        <p className="mt-1 max-w-sm text-sm text-navy-400">Admins and ticketing agents create itineraries. Ask an admin if you need access.</p>
      </Card>
    </>
  );
}
