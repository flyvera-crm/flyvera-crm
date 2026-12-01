import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Icon } from "@/components/icons";
import {
  itineraryDate,
  NOT_A_TICKET,
  NOT_PROVIDED,
  PROPOSED_LABEL,
  PROPOSED_NOTICE,
  priceHeading,
  priceLabel,
  routeSummary,
  stopsLabel,
  type ManualItinerary,
} from "@/lib/itinerary-rules";

export type ItineraryViewData = Pick<
  ManualItinerary,
  | "status"
  | "journeyType"
  | "passengerName"
  | "passengerEmail"
  | "passengerPhone"
  | "airlineReference"
  | "segments"
  | "notes"
  | "contactEmail"
  | "ticketPrice"
  | "priceCurrency"
> & { code: string | null };

export function ItineraryStatusBadge({ status }: { status: ManualItinerary["status"] }) {
  return status === "Confirmed" ? <Badge tone="success">Confirmed</Badge> : <Badge tone="warning">Proposed</Badge>;
}

const Missing = () => <span className="font-normal text-navy-300">{NOT_PROVIDED}</span>;

/** The itinerary as the passenger will see it (same content as the PDF). Shows only what was entered. */
export function ItineraryView({ it }: { it: ItineraryViewData }) {
  const proposed = it.status !== "Confirmed";
  // Shown only when entered (itineraries saved before these fields existed have neither).
  const price = priceLabel(it.ticketPrice, it.priceCurrency);
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-navy-900 px-5 py-4 text-white sm:px-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-gold-300">Flight itinerary</p>
          <p className="mt-0.5 font-mono text-sm text-sky-brand-light">{it.code ?? "Not saved yet"}</p>
        </div>
        <ItineraryStatusBadge status={it.status} />
      </div>
      {proposed ? (
        <div className="flex flex-col gap-1 border-b border-gold-500/40 bg-gold-50 px-5 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <span className="font-bold text-navy-900">{PROPOSED_LABEL}</span>
          <span className="text-xs font-medium text-navy-700">{PROPOSED_NOTICE}</span>
        </div>
      ) : (
        <div className="flex flex-col gap-1 border-b border-sky-brand/30 bg-sky-brand-light px-5 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <span className="font-bold text-navy-900">CONFIRMED</span>
          <span className="text-xs font-medium text-navy-700">
            Airline booking reference <span className="font-mono font-semibold">{it.airlineReference ?? NOT_PROVIDED}</span>
          </span>
        </div>
      )}

      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 px-5 py-5 text-sm sm:grid-cols-3 sm:px-6">
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-navy-400">Passenger</dt>
          <dd className="mt-0.5 font-semibold text-navy-900">{it.passengerName.trim() || <Missing />}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-navy-400">Email</dt>
          <dd className="mt-0.5 break-all text-navy-700">{it.passengerEmail || <Missing />}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-navy-400">Phone</dt>
          <dd className="mt-0.5 text-navy-700">{it.passengerPhone || <Missing />}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-navy-400">Journey</dt>
          <dd className="mt-0.5 text-navy-700">{it.journeyType}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-navy-400">Airline booking reference</dt>
          <dd className="mt-0.5 font-mono text-navy-700">{it.airlineReference ?? <span className="font-sans text-navy-300">{proposed ? "Not yet issued" : NOT_PROVIDED}</span>}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold uppercase tracking-wide text-navy-400">Route</dt>
          <dd className="mt-0.5 text-navy-700">{routeSummary(it.segments) || <Missing />}</dd>
        </div>
        {price && (
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-navy-400">{priceHeading(it.status)}</dt>
            <dd className="mt-0.5 font-semibold tabular-nums text-navy-900">{price}</dd>
          </div>
        )}
        {it.contactEmail && (
          <div className={price ? "sm:col-span-2" : "sm:col-span-3"}>
            <dt className="text-xs font-semibold uppercase tracking-wide text-navy-400">Contact email</dt>
            <dd className="mt-0.5 break-all text-navy-700">{it.contactEmail}</dd>
          </div>
        )}
      </dl>

      <ol className="space-y-3 border-t border-navy-50 px-5 py-5 sm:px-6">
        {it.segments.map((s, i) => (
          <li key={i} className="overflow-hidden rounded-xl border border-navy-100 border-l-4 border-l-sky-brand">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
              <p className="text-sm">
                <span className="text-xs font-semibold text-navy-400">Flight {i + 1}</span>{" "}
                <span className="ml-1 font-semibold text-navy-900">{s.flightNumber || NOT_PROVIDED}</span>{" "}
                <span className="text-navy-500">{s.airline}</span>
              </p>
              <Badge tone="info">{s.stops === null ? "Stops: not provided" : stopsLabel(s.stops)}</Badge>
            </div>
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="text-xl font-bold tabular-nums text-navy-900">{s.departTime ?? "--:--"}</p>
                <p className="break-words text-sm font-semibold text-sky-brand-dark">{s.from || NOT_PROVIDED}</p>
                <p className="text-xs text-navy-500">Departs {itineraryDate(s.departDate)}</p>
              </div>
              <Icon name="plane" size={18} className="text-sky-brand" />
              <div className="min-w-0 text-right">
                <p className="text-xl font-bold tabular-nums text-navy-900">{s.arriveTime ?? "--:--"}</p>
                <p className="break-words text-sm font-semibold text-sky-brand-dark">{s.to || NOT_PROVIDED}</p>
                <p className="text-xs text-navy-500">Arrives {itineraryDate(s.arriveDate)}</p>
              </div>
            </div>
            <p className="bg-navy-50 px-4 py-2 text-xs text-navy-700">
              <span className="font-semibold">Cabin:</span> {s.cabin ?? NOT_PROVIDED}
              <span className="mx-2 text-navy-300">·</span>
              <span className="font-semibold">Baggage:</span> {s.baggage ?? NOT_PROVIDED}
            </p>
          </li>
        ))}
      </ol>

      {it.notes && (
        <div className="border-t border-navy-50 px-5 py-4 sm:px-6">
          <p className="text-xs font-semibold uppercase tracking-wide text-navy-400">Notes</p>
          <p className="mt-1 whitespace-pre-line text-sm text-navy-700">{it.notes}</p>
        </div>
      )}
      <p className="border-t border-navy-50 px-5 py-3 text-xs text-navy-400 sm:px-6">
        Times are local to each airport. {NOT_A_TICKET}
      </p>
    </Card>
  );
}
