// SAMPLE electronic ticket for a Duffel TEST order: a DEMONSTRATION document. Pure and unit-tested.
//
// Rules:
//  • Flights, cabin, baggage and fare come only from the stored test order (via sampleItinerary), i.e.
//    Duffel's test environment and its fictional "Duffel Airways": nothing is invented.
//  • Passenger names are FIXED FICTIONAL names ("SAMPLE/PASSENGER ONE"). They can't be typed, so a real
//    person's name can never be put on a sample ticket.
//  • The SAMPLE reference and SAMPLE ticket numbers are generated, labelled SAMPLE, and can never have the
//    shape of a real PNR (5–8 letters / digits) or ticket number (13 digits). The Duffel test order
//    reference is never used as either.
//  • Nothing here reads or writes bookings, PNR records, tickets, payments or invoices.
import { sampleItinerary, type SampleItinerary, type StoredOffer, type StoredTestOrder } from "@/lib/sample-itinerary";

export const SAMPLE_TICKET_DISCLAIMER = "Demonstration document only. No airline ticket has been issued.";
const FICTIONAL = ["ONE", "TWO", "THREE", "FOUR", "FIVE", "SIX", "SEVEN", "EIGHT", "NINE"];

/** A short code derived from the CRM's own row ID (not from any supplier reference): 6 letters / digits. */
export function sampleCode(rowId: string) {
  let h = 0x811c9dc5;
  for (const ch of rowId) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  let code = "";
  const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0 / O / 1 / I
  for (let i = 0; i < 6; i++) {
    code += ALPHABET[h % ALPHABET.length];
    h = (Math.floor(h / ALPHABET.length) ^ Math.imul(h, 0x9e3779b1)) >>> 0;
  }
  return code;
}

/** "SAMPLE-K3F9QZ": always starts with SAMPLE-, so it can't pass for a PNR. */
export const sampleReference = (rowId: string) => `SAMPLE-${sampleCode(rowId)}`;
/** "SAMPLE-TKT-K3F9QZ-01": never the 13 digits of a real ticket number. */
export const sampleTicketNumber = (rowId: string, i: number) => `SAMPLE-TKT-${sampleCode(rowId)}-${String(i + 1).padStart(2, "0")}`;

export type SampleTicketPassenger = { name: string; type: string; ticketNumber: string };
export type SampleTicket = {
  reference: string;
  sourceOrderReference: string; // the Duffel TEST order: shown only as the source, never as a PNR or ticket
  passengers: SampleTicketPassenger[];
  itinerary: SampleItinerary;
};

export function sampleTicket(order: StoredTestOrder, offer: StoredOffer = null): SampleTicket {
  const itinerary = sampleItinerary(order, offer); // refuses orders that aren't TEST / Duffel / with flights
  const types = itinerary.passengers.length ? itinerary.passengers : ["Passenger"];
  return {
    reference: sampleReference(order.id),
    sourceOrderReference: order.provider_order_id,
    passengers: types.slice(0, FICTIONAL.length).map((type, i) => ({
      name: `SAMPLE/PASSENGER ${FICTIONAL[i]}`,
      type,
      ticketNumber: sampleTicketNumber(order.id, i),
    })),
    itinerary,
  };
}
