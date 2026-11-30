// SAMPLE flight itinerary for a Duffel TEST order: what the PDF shows, taken ONLY from what the CRM stored
// (supplier_test_orders, plus its flight_offers row). Pure and unit-tested.
//
// Rules:
//  • Nothing is invented. A detail that wasn't stored is either left out (optional details such as a
//    terminal) or shown as "Not provided by the supplier" (details a reader would expect).
//  • Passenger names are NOT available: test orders are stored without passenger details (Phase C), so the
//    itinerary lists passengers by type only.
//  • It is a SAMPLE from Duffel's test environment: the reference is the Duffel TEST ORDER reference (never
//    called a PNR or airline booking reference), no ticket numbers are shown, and it is never linked to a
//    real booking, ticket, PNR, payment or invoice.

export const SAMPLE_BANNER = "SAMPLE — NOT VALID FOR TRAVEL";
export const SAMPLE_NOTICE = "Sandbox data only. No airline ticket has been issued.";
export const NOT_PROVIDED = "Not provided by the supplier";

type J = Record<string, unknown>;
const obj = (v: unknown): J => (v && typeof v === "object" && !Array.isArray(v) ? (v as J) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown, max = 120) => (typeof v === "string" && v.trim() ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : null);
const code = (v: unknown, len: number) => {
  const s = typeof v === "string" ? v.trim().toUpperCase() : "";
  return new RegExp(`^[A-Z0-9]{${len}}$`).test(s) ? s : null;
};
const amount = (v: unknown) => (typeof v === "string" && /^\d+(\.\d+)?$/.test(v) ? Number(v) : typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);

/** The stored test order, as read from supplier_test_orders (as the signed-in user). */
export type StoredTestOrder = {
  id: string;
  provider: string;
  provider_order_id: string;
  order_type: string;
  status: string;
  total_amount: number | string | null;
  currency: string | null;
  test_mode: boolean;
  raw: unknown;
  created_at: string;
};
/** Its offer, when still readable (flight_offers row). */
export type StoredOffer = { itinerary: unknown; baggage: unknown; fare_rules: unknown; base_amount: number | string; tax_amount: number | string; currency: string } | null;

export type ItineraryAirport = { code: string | null; name: string | null; city: string | null; terminal: string | null };
export type ItinerarySegment = {
  carrierCode: string | null;
  carrierName: string | null;
  flightNumber: string | null;
  operatingCarrier: string | null; // only when different from the marketing carrier
  from: ItineraryAirport;
  to: ItineraryAirport;
  departDate: string | null; // YYYY-MM-DD, local airport time as the supplier gave it
  departTime: string | null; // HH:MM
  arriveDate: string | null;
  arriveTime: string | null;
  duration: string | null; // "37m", "7h 20m"
  aircraft: string | null;
  cabin: string | null;
  baggage: string[]; // "Adult: 1 checked bag, 1 carry-on bag"
};
export type ItinerarySlice = { label: string; from: string | null; to: string | null; duration: string | null; fareBrand: string | null; segments: ItinerarySegment[] };

export type SampleItinerary = {
  testOrderReference: string;
  supplier: string;
  orderType: string;
  status: string;
  createdAt: string;
  airline: string | null;
  passengers: string[]; // "Adult", "Child (age 7)": types only, never names
  slices: ItinerarySlice[];
  fare: { total: number | null; currency: string | null; base: number | null; tax: number | null; taxLines: { label: string; amount: number }[] };
  conditions: { label: string; value: string }[];
};

/** "PT7H20M" → "7h 20m"; "P1DT2H" → "1d 2h"; anything else → null. */
export function readableDuration(iso: unknown) {
  const m = typeof iso === "string" ? /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(iso) : null;
  if (!m) return null;
  return [m[1] && `${Number(m[1])}d`, m[2] && `${Number(m[2])}h`, m[3] && `${Number(m[3])}m`].filter(Boolean).join(" ") || null;
}

/** "2027-01-15T10:50:00" → date "2027-01-15", time "10:50" (local airport time; no time-zone conversion). */
function splitLocal(v: unknown): [string | null, string | null] {
  const s = typeof v === "string" ? v : "";
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(s);
  return m ? [m[1], m[2]] : [null, null];
}

function airport(place: unknown, terminal: unknown): ItineraryAirport {
  const p = obj(place);
  return { code: code(p.iata_code, 3), name: str(p.name, 80), city: str(p.city_name, 60) ?? str(obj(p.city).name, 60), terminal: str(terminal, 10) };
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const BAG: Record<string, string> = { checked: "checked bag", carry_on: "carry-on bag" };

function passengerLabel(p: J) {
  const type = typeof p.type === "string" ? p.type : null;
  const age = typeof p.age === "number" ? p.age : null;
  if (type === "adult") return "Adult";
  if (type === "child" || (age !== null && age >= 2 && age < 18)) return age !== null ? `Child (age ${age})` : "Child";
  if (type === "infant_without_seat" || (age !== null && age < 2)) return age !== null ? `Infant (age ${age})` : "Infant";
  return "Passenger";
}

function conditionText(c: unknown) {
  const x = obj(c);
  if (typeof x.allowed !== "boolean") return NOT_PROVIDED;
  if (!x.allowed) return "Not allowed";
  const fee = amount(x.penalty_amount);
  const cur = code(x.penalty_currency, 3);
  return fee !== null && cur ? (fee === 0 ? "Allowed, no penalty" : `Allowed, penalty ${cur} ${fee.toFixed(2)}`) : "Allowed (penalty not provided)";
}

/** Whether a stored test order can produce a sample itinerary: TEST, from Duffel, with at least one flight. */
export function itineraryEligible(order: Pick<StoredTestOrder, "provider" | "test_mode" | "raw">) {
  return order.test_mode === true && order.provider === "Duffel" && arr(obj(order.raw).slices).some((s) => arr(obj(s).segments).length > 0);
}

/** Builds the sample itinerary from the stored order (and its offer for anything the order lacks). */
export function sampleItinerary(order: StoredTestOrder, offer: StoredOffer = null): SampleItinerary {
  if (!itineraryEligible(order)) throw new Error("This test order has no flights to show.");
  const raw = obj(order.raw);
  const offerIt = obj(offer?.itinerary);
  const passengers = arr(raw.passengers).map(obj);
  const paxIndex = new Map(passengers.map((p, i) => [p.id, i]));
  const offerSlices = arr(offerIt.slices).map(obj);

  const slices: ItinerarySlice[] = arr(raw.slices).map((sl, i) => {
    const s = obj(sl);
    const segments = arr(s.segments).map((sg, j) => {
      const g = obj(sg);
      const mk = obj(g.marketing_carrier);
      const op = obj(g.operating_carrier);
      const carrierCode = code(mk.iata_code, 2);
      const operating = code(op.iata_code, 2);
      const [departDate, departTime] = splitLocal(g.departing_at);
      const [arriveDate, arriveTime] = splitLocal(g.arriving_at);
      const segPax = arr(g.passengers).map(obj);
      const offerSeg = obj(arr(offerSlices[i]?.segments)[j]);
      const cabin = str(obj(segPax[0]).cabin_class_marketing_name, 40) ?? str(obj(segPax[0]).cabin_class, 40)?.replace(/_/g, " ") ?? str(offerSeg.cabin, 40);
      const baggage = segPax
        .map((p) => {
          const bags = arr(p.baggages)
            .map(obj)
            .filter((b) => typeof b.type === "string" && typeof b.quantity === "number" && (b.quantity as number) >= 0)
            .map((b) => plural(b.quantity as number, BAG[b.type as string] ?? String(b.type).replace(/_/g, " ")));
          const who = passengerLabel(passengers[paxIndex.get(p.passenger_id) ?? -1] ?? {});
          return `${who}: ${bags.length ? bags.join(", ") : "no baggage included"}`;
        })
        .filter((line, k, all) => all.indexOf(line) === k);
      return {
        carrierCode,
        carrierName: str(mk.name, 60),
        flightNumber: str(g.marketing_carrier_flight_number, 8),
        operatingCarrier: operating && operating !== carrierCode ? (str(op.name, 60) ? `${str(op.name, 60)} (${operating})` : operating) : null,
        from: airport(g.origin, g.origin_terminal),
        to: airport(g.destination, g.destination_terminal),
        departDate,
        departTime,
        arriveDate,
        arriveTime,
        duration: readableDuration(g.duration),
        aircraft: str(obj(g.aircraft).name, 60),
        cabin: cabin ? cabin.charAt(0).toUpperCase() + cabin.slice(1) : null,
        baggage,
      };
    });
    const count = arr(raw.slices).length;
    return {
      label: count === 2 && i === 1 ? "Return" : count === 2 || count === 1 ? "Outbound" : `Flight ${i + 1}`,
      from: code(obj(s.origin).iata_code, 3) ?? segments[0]?.from.code ?? null,
      to: code(obj(s.destination).iata_code, 3) ?? segments.at(-1)?.to.code ?? null,
      duration: readableDuration(s.duration),
      fareBrand: str(s.fare_brand_name, 60) ?? str(offerSlices[i]?.fareBrand, 60),
      segments,
    };
  });

  // Fare: the order's own amounts; the split only when the supplier gave it in the same currency and it adds up.
  const currency = code(raw.total_currency, 3) ?? (order.currency && /^[A-Z]{3}$/.test(order.currency) ? order.currency : null);
  const total = amount(raw.total_amount) ?? (order.total_amount === null ? null : Number(order.total_amount));
  const base = amount(raw.base_amount);
  const tax = amount(raw.tax_amount);
  const split = total !== null && base !== null && tax !== null && raw.base_currency === currency && raw.tax_currency === currency && Math.abs(base + tax - total) < 0.005;
  const taxLines = split
    ? arr(raw.tax_breakdown)
        .map(obj)
        .map((t) => {
          // The supplier's own wording, shortened to its first clause: "UK Air Passenger Duty, an excise…" → "UK Air Passenger Duty".
          const clause = str(t.description, 200)?.split(/[,;(]|\.\s/)[0]?.trim() ?? "";
          const short = clause.length > 48 ? `${clause.slice(0, 48).replace(/\s+\S*$/, "")}…` : clause || null;
          const label = [str(t.code, 10), short].filter(Boolean).join(" · ") || str(t.type, 30) || "Tax";
          return { label, amount: amount(t.amount) ?? amount(t.total_amount), cur: str(t.currency, 3) ?? str(t.amount_currency, 3) ?? str(t.total_currency, 3) };
        })
        .filter((t): t is { label: string; amount: number; cur: string | null } => t.amount !== null && (t.cur === null || t.cur === currency))
        .map(({ label, amount }) => ({ label, amount }))
    : [];

  const rules = obj(raw.conditions);
  const offerRules = obj(obj(offer?.fare_rules).offer);
  const pick = (k: string) => (rules[k] !== undefined ? rules[k] : offerRules[k]);
  const owner = obj(raw.owner);

  return {
    testOrderReference: order.provider_order_id,
    supplier: "Duffel (test environment)",
    orderType: order.order_type === "hold" ? "Hold" : "Instant",
    status: order.status,
    createdAt: order.created_at,
    airline: [str(owner.name, 60), code(owner.iata_code, 2)].filter(Boolean).join(" · ") || null,
    passengers: passengers.length ? passengers.map(passengerLabel) : [],
    slices,
    fare: { total, currency, base: split ? base : null, tax: split ? tax : null, taxLines },
    conditions: [
      { label: "Refund before departure", value: conditionText(pick("refund_before_departure")) },
      { label: "Change before departure", value: conditionText(pick("change_before_departure")) },
    ],
  };
}
