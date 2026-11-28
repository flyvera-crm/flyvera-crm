import Link from "next/link";
import { getNavItem } from "@/config/navigation";
import type { FlightSupplier } from "@/lib/flight-suppliers";
import { Icon } from "@/components/icons";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";

// The Flights page states plainly whether live flight data is available. With no supplier connected it
// shows NO search form and NO results: fares and availability only ever come from an authorised supplier.
export function FlightSupplierStatus({ suppliers }: { suppliers: readonly Pick<FlightSupplier, "name" | "kind" | "testMode">[] }) {
  const item = getNavItem("/flights");
  const connected = suppliers.length > 0;
  return (
    <>
      <PageHeader eyebrow="Operations" title={item.label} description="Live fares and availability from authorised flight suppliers." />
      <Card className="px-6 py-8 sm:px-8">
        <div className="flex items-start gap-4">
          <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-navy-900 text-sky-brand">
            <Icon name="plane" size={22} />
          </div>
          <div className="min-w-0">
            {connected ? (
              <>
                <h2 className="text-lg font-semibold text-navy-900">Connected flight suppliers</h2>
                <ul className="mt-2 space-y-1 text-sm text-navy-600">
                  {suppliers.map((s) => (
                    <li key={s.name}>
                      <span className="font-medium text-navy-900">{s.name}</span> · {s.kind}
                      {s.testMode && <span className="ml-2 rounded-md bg-amber-500 px-1.5 py-0.5 text-[11px] font-bold text-white">TEST MODE</span>}
                    </li>
                  ))}
                </ul>
                {suppliers.some((s) => s.testMode) && (
                  <p className="mt-2 max-w-2xl text-sm text-amber-800" data-testid="supplier-test-mode">
                    Test mode: offers come from the supplier&apos;s test environment. They are sandbox data, not real fares or availability,
                    and nothing can be booked or ticketed for real. Use the manual workflow on each booking for real reservations.
                  </p>
                )}
              </>
            ) : (
              <>
                <h2 className="text-lg font-semibold text-navy-900" data-testid="no-supplier">
                  No live flight supplier is connected
                </h2>
                <p className="mt-2 max-w-2xl text-sm text-navy-500">
                  Fares and availability appear here only from an authorised GDS, NDC or consolidator connection. Until one is
                  configured, the CRM doesn&apos;t search, show or store flight prices, so nothing here could be mistaken for live
                  availability.
                </p>
              </>
            )}
          </div>
        </div>

        <div className="mt-6 grid gap-3 border-t border-navy-50 pt-6 text-sm sm:grid-cols-2">
          <div className="rounded-xl bg-navy-50/60 p-4">
            <p className="font-semibold text-navy-900">Working today</p>
            <p className="mt-1 text-navy-500">
              Record a reservation (PNR), check it with the airline or consolidator, and record tickets copied from their e-ticket,
              on each booking.
            </p>
            <Link href="/bookings" className="mt-3 inline-flex items-center gap-1.5 font-semibold text-sky-brand-dark hover:text-navy-900">
              Go to bookings <Icon name="arrowRight" size={14} />
            </Link>
          </div>
          <div className="rounded-xl bg-navy-50/60 p-4">
            <p className="font-semibold text-navy-900">After a supplier account is connected</p>
            <p className="mt-1 text-navy-500">
              Live search, fare comparison (baggage, stops, timings, fare rules) and quotations built from the supplier&apos;s actual
              offers. Booking and ticketing through the supplier always need a person&apos;s approval first.
            </p>
          </div>
        </div>
      </Card>
    </>
  );
}
