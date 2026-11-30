// "Test orders": orders created in Duffel's TEST environment, newest first. Read-only. Every value is
// what Duffel's test environment returned; booking references and documents are TEST data, never a real
// airline PNR or ticket, and test orders are never bookings, tickets or invoices in the CRM.
import type { ReactNode } from "react";
import { Card, CardHeader } from "@/components/ui/Card";
import { formatDate } from "@/lib/format";
import type { TestOrderView } from "@/lib/suppliers/duffel-orders";

const money = (n: number | null, cur: string | null) => (n === null || !cur ? "Not stated by Duffel" : `${cur} ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);

export function TestOrders({ orders }: { orders: TestOrderView[] }) {
  return (
    <Card>
      <CardHeader
        title="Test orders"
        subtitle="Orders created in Duffel's test environment. TEST only: not real bookings, PNRs or tickets, and kept apart from bookings, tickets and invoices."
      />
      <div className="p-5 sm:p-6">
        {orders.length === 0 ? (
          <p className="text-sm text-navy-500" data-testid="no-test-orders">
            No test orders yet. Open a saved search, find a Duffel test offer and use &quot;Create test order&quot; (admins and ticketing agents).
          </p>
        ) : (
          <ul className="divide-y divide-navy-100 rounded-xl border border-amber-200" aria-label="Test orders">
            {orders.map((o) => (
              <li key={o.id}>
                <details>
                  <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-amber-50/50 [&::-webkit-details-marker]:hidden">
                    <span className="rounded-md bg-amber-500 px-1.5 py-0.5 text-[11px] font-bold text-white">TEST</span>
                    <span className="font-semibold text-navy-900">{money(o.total, o.currency)}</span>
                    <span className="rounded-full bg-navy-50 px-2 py-0.5 text-xs font-medium text-navy-600">
                      {o.type} · {o.status}
                    </span>
                    <span className="text-sm text-navy-600">{o.route}</span>
                    <span className="font-mono text-xs text-navy-500">Duffel {o.duffelOrderId}</span>
                    <span className="ml-auto text-xs text-navy-400">
                      {o.createdBy} · {formatDate(o.createdAt)}
                    </span>
                  </summary>
                  <div className="space-y-3 border-t border-navy-100 bg-amber-50/30 px-4 py-4 text-sm">
                    <dl className="grid gap-x-6 gap-y-1.5 sm:grid-cols-[max-content_1fr]">
                      <Item label="Duffel test order" value={<span className="font-mono">{o.duffelOrderId}</span>} />
                      <Item label="Test booking reference" value={o.bookingReference ? <span className="font-mono">{o.bookingReference} (TEST, not a real airline PNR)</span> : "None returned"} />
                      <Item label="Type and status" value={`${o.type} order · ${o.status}`} />
                      <Item label="Payment" value={`${o.paymentStatus}${o.paymentRequiredBy ? ` · pay by ${o.paymentRequiredBy.slice(0, 16).replace("T", " ")} UTC` : ""}`} />
                      <Item label="Total" value={money(o.total, o.currency)} />
                      <Item label="Flights" value={o.flights.length ? o.flights.join(" · ") : "Not stated by Duffel"} />
                      <Item
                        label="Test documents"
                        value={o.documents.length ? o.documents.map((d) => `${d.type} ${d.identifier} (TEST, not a real ticket)`).join(" · ") : "None (held orders have no documents)"}
                      />
                      <Item label="Duffel allows" value={o.availableActions.length ? o.availableActions.join(", ") : "Not stated by Duffel"} />
                    </dl>
                    {o.itineraryAvailable && (
                      <div className="flex flex-wrap items-center gap-2" aria-label="Sample itinerary">
                        <a
                          href={`/flights/test-orders/${o.id}/itinerary`}
                          download
                          className="inline-flex items-center gap-2 rounded-lg bg-navy-900 px-3 py-2 text-sm font-semibold text-white hover:bg-navy-800"
                        >
                          Generate Sample Itinerary PDF
                        </a>
                        <a
                          href={`/flights/test-orders/${o.id}/itinerary?view=1`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-lg border border-navy-100 bg-white px-3 py-2 text-sm font-medium text-navy-700 hover:bg-navy-50"
                        >
                          Preview
                        </a>
                        <span className="text-xs text-amber-800">A4 PDF marked &quot;SAMPLE — NOT VALID FOR TRAVEL&quot;. No airline ticket has been issued.</span>
                      </div>
                    )}
                    {o.itineraryAvailable && (
                      <div className="flex flex-wrap items-center gap-2" aria-label="Sample ticket">
                        <a
                          href={`/flights/test-orders/${o.id}/ticket`}
                          download
                          className="inline-flex items-center gap-2 rounded-lg border border-navy-900 bg-white px-3 py-2 text-sm font-semibold text-navy-900 hover:bg-navy-50"
                        >
                          Generate Sample Ticket PDF
                        </a>
                        <a
                          href={`/flights/test-orders/${o.id}/ticket?view=1`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-lg border border-navy-100 bg-white px-3 py-2 text-sm font-medium text-navy-700 hover:bg-navy-50"
                        >
                          Preview ticket
                        </a>
                        <span className="text-xs text-amber-800">
                          Demonstration document only: fictional passengers, SAMPLE reference and ticket numbers. No airline ticket has been issued, and nothing is
                          recorded under Tickets.
                        </span>
                      </div>
                    )}
                    <p className="text-xs text-amber-800">
                      TEST order in Duffel&apos;s test environment. No passenger details are kept in the CRM. For real reservations, use the manual
                      workflow on each booking.
                    </p>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

function Item({ label, value }: { label: string; value: ReactNode }) {
  return (
    <>
      <dt className="font-medium text-navy-500">{label}</dt>
      <dd className="text-navy-800">{value}</dd>
    </>
  );
}
