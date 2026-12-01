"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { fold } from "@/lib/customer-search";
import { routeSummary, type ManualItinerary } from "@/lib/itinerary-rules";
import { Card } from "@/components/ui/Card";
import { Icon } from "@/components/icons";
import { formatDate } from "@/lib/format";
import { ItineraryStatusBadge } from "./ItineraryView";

/** Saved itineraries, newest first, with a search box. Each opens its detail page. */
export function ItinerariesList({ itineraries }: { itineraries: ManualItinerary[] }) {
  const [query, setQuery] = useState("");
  const visible = useMemo(() => {
    const q = fold(query.trim());
    if (!q) return itineraries;
    return itineraries.filter((it) => {
      const hay = fold(
        [it.code, it.passengerName, it.passengerEmail ?? "", it.passengerPhone ?? "", it.airlineReference ?? "", it.status, it.journeyType, routeSummary(it.segments), ...it.segments.map((s) => `${s.airline} ${s.flightNumber}`)].join(" "),
      );
      return q.split(/\s+/).every((w) => hay.includes(w));
    });
  }, [itineraries, query]);

  return (
    <Card className="overflow-hidden">
      <div className="border-b border-navy-50 p-4 sm:p-5">
        <label className="relative block max-w-md">
          <span className="sr-only">Search itineraries</span>
          <Icon name="search" size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-navy-300" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Passenger, IT number, flight, airport…"
            className="h-10 w-full rounded-xl border border-navy-100 bg-canvas pl-10 pr-3 text-sm text-navy-900 placeholder:text-navy-300 focus:border-sky-brand focus:bg-white focus:outline-none focus:ring-4 focus:ring-sky-brand/15"
          />
        </label>
      </div>
      {visible.length === 0 ? (
        <div className="flex flex-col items-center px-6 py-16 text-center">
          <Icon name="route" size={28} className="text-navy-300" />
          <p className="mt-3 font-semibold text-navy-900">{itineraries.length ? "No itineraries match" : "No itineraries yet"}</p>
          <p className="mt-1 text-sm text-navy-400">{itineraries.length ? "Try another search." : "Create one with New itinerary."}</p>
        </div>
      ) : (
        <ul className="divide-y divide-navy-50">
          {visible.map((it) => (
            <li key={it.dbId} className="relative flex flex-col gap-1 px-4 py-3.5 hover:bg-sky-brand-light/40 sm:flex-row sm:items-center sm:justify-between sm:px-6">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-mono text-xs text-navy-400">{it.code}</span>
                  <Link href={`/itineraries/${it.code}`} className="font-semibold text-navy-900 after:absolute after:inset-0">
                    {it.passengerName}
                  </Link>
                  <ItineraryStatusBadge status={it.status} />
                </p>
                <p className="mt-0.5 truncate text-xs text-navy-500">
                  {it.journeyType} · {routeSummary(it.segments)} · {it.segments.length} {it.segments.length === 1 ? "flight" : "flights"}
                </p>
              </div>
              <p className="shrink-0 text-xs text-navy-400">
                First flight {it.segments[0]?.departDate ? formatDate(it.segments[0].departDate) : "—"} · Updated {formatDate(it.updatedAt.slice(0, 10))}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
