// Booking list search. Pure and unit-tested. Matches every word typed (accents and case ignored) against the
// booking reference (FV-…), title, destination, customer, quotation, agent, supplier references on services,
// and the airline PNRs recorded by Ticketing (record and airline locators).
import type { Booking } from "@/types/crm";
import { fold } from "@/lib/customer-search";

export function bookingMatches(b: Booking, query: string) {
  const q = fold(query.trim());
  if (!q) return true;
  const hay = fold(
    [
      b.id,
      b.title,
      b.destination,
      b.customerName,
      b.customerId,
      b.quoteId ?? "",
      b.agent,
      ...b.services.map((s) => s.ref ?? ""),
      ...(b.pnrs ?? []).flatMap((p) => [p.locator, p.airlineLocator ?? ""]),
    ].join(" "),
  );
  return q.split(/\s+/).every((w) => hay.includes(w));
}
