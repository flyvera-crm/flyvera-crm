// Manual itineraries (Itinerary Generator): types, validation and the database row shape. Pure: shared by
// the editor in the browser, the Server Action, the PDF and the tests. The database checks the same rules
// (migrations 28, 30 and 31), so nothing invalid is stored even if this file is bypassed.
//
// Nothing is ever filled in: a field the agent leaves empty stays empty and is shown as "Not provided".
// There is no ticket-number field. An itinerary is "Proposed" until the agent records the airline booking
// reference the airline gave them and marks it "Confirmed".

import type { AppRole } from "@/config/roles";

/** Who works with manual itineraries: they read, create and edit (mirrors migration 28). */
export const ITINERARY_ROLES: AppRole[] = ["admin", "ticketing_agent"];
export const canUseItineraries = (role: AppRole | undefined) => Boolean(role && ITINERARY_ROLES.includes(role));
export const ITINERARY_CODE_RE = /^IT-\d+$/;

/** "Return" is a single return-direction flight (one flight, like One-way); Round-trip has out and back. */
export type JourneyType = "One-way" | "Return" | "Round-trip" | "Multi-city";
export const JOURNEY_TYPES: JourneyType[] = ["One-way", "Return", "Round-trip", "Multi-city"];

export type CabinClass = "Economy" | "Premium Economy" | "Business Class" | "First Class";
export const CABIN_CLASSES: CabinClass[] = ["Economy", "Premium Economy", "Business Class", "First Class"];

export type PriceCurrency = "USD" | "CAD" | "GBP";
export const PRICE_CURRENCIES: PriceCurrency[] = ["USD", "CAD", "GBP"];

/** The contact email a new itinerary starts with; the agent can change or clear it per itinerary. */
export const DEFAULT_CONTACT_EMAIL = "flyveratravel@yahoo.com";

export type ItineraryStatus = "Proposed" | "Confirmed";
export const ITINERARY_STATUSES: ItineraryStatus[] = ["Proposed", "Confirmed"];

/** One flight as stored (database JSON keys). Optional details are null when not given. */
export type ItinerarySegment = {
  airline: string;
  flightNumber: string;
  from: string;
  to: string;
  departDate: string; // YYYY-MM-DD
  departTime: string | null; // HH:MM, local time
  arriveDate: string | null;
  arriveTime: string | null;
  stops: number | null; // null = not specified
  baggage: string | null;
  cabin: CabinClass | null; // null = not specified (flights saved before cabin class existed have none)
};

/** The only keys a stored segment may have (the database refuses any other). */
export const SEGMENT_KEYS = ["airline", "flightNumber", "from", "to", "departDate", "departTime", "arriveDate", "arriveTime", "stops", "baggage", "cabin"] as const;

export type ManualItinerary = {
  dbId: string;
  code: string; // IT-5001
  status: ItineraryStatus;
  journeyType: JourneyType;
  passengerName: string;
  passengerEmail: string | null;
  passengerPhone: string | null;
  airlineReference: string | null;
  segments: ItinerarySegment[];
  notes: string | null;
  /** null = never set (saved before migration 31); "" = cleared by the agent. Printed only when it has a value. */
  contactEmail: string | null;
  ticketPrice: number | null;
  priceCurrency: PriceCurrency | null; // set exactly when ticketPrice is
  createdAt: string;
  updatedAt: string;
  createdByName: string | null;
  updatedByName: string | null;
};

/** What the editor holds: every field as typed. `stops` is "" when not specified. */
export type SegmentForm = {
  airline: string;
  flightNumber: string;
  from: string;
  to: string;
  departDate: string;
  departTime: string;
  arriveDate: string;
  arriveTime: string;
  stops: string;
  baggage: string;
  cabin: string; // "" = not specified
};
export type ItineraryForm = {
  status: ItineraryStatus;
  journeyType: JourneyType;
  passengerName: string;
  passengerEmail: string;
  passengerPhone: string;
  airlineReference: string;
  notes: string;
  contactEmail: string;
  ticketPrice: string; // as typed; "" = no price
  priceCurrency: PriceCurrency;
  segments: SegmentForm[];
};

export const NOT_PROVIDED = "Not provided";
export const PROPOSED_LABEL = "PROPOSED — NOT CONFIRMED";
export const PROPOSED_NOTICE = "Not booked or confirmed by the airline. Flights, times and availability can change.";
export const NOT_A_TICKET = "This itinerary is not an e-ticket, booking confirmation, receipt or invoice.";
export const MAX_SEGMENTS = 16;
/** "Not specified" plus the choices the editor offers. */
export const STOP_CHOICES = ["", "0", "1", "2", "3"] as const;

/** Minimum flights per journey type: one-way and return one flight; a round trip out and back; multi-city two legs. */
export const minSegments = (t: JourneyType) => (t === "One-way" || t === "Return" ? 1 : 2);

export const emptySegmentForm = (): SegmentForm => ({
  airline: "",
  flightNumber: "",
  from: "",
  to: "",
  departDate: "",
  departTime: "",
  arriveDate: "",
  arriveTime: "",
  stops: "",
  baggage: "",
  cabin: "",
});

export const emptyItineraryForm = (journeyType: JourneyType = "One-way"): ItineraryForm => ({
  status: "Proposed",
  journeyType,
  passengerName: "",
  passengerEmail: "",
  passengerPhone: "",
  airlineReference: "",
  notes: "",
  contactEmail: DEFAULT_CONTACT_EMAIL,
  ticketPrice: "",
  priceCurrency: "USD",
  segments: Array.from({ length: minSegments(journeyType) }, emptySegmentForm),
});

export const itineraryToForm = (it: ManualItinerary): ItineraryForm => ({
  status: it.status,
  journeyType: it.journeyType,
  passengerName: it.passengerName,
  passengerEmail: it.passengerEmail ?? "",
  passengerPhone: it.passengerPhone ?? "",
  airlineReference: it.airlineReference ?? "",
  notes: it.notes ?? "",
  // Never set (saved before contact emails existed): offer the default, which the agent sees and can change.
  contactEmail: it.contactEmail ?? DEFAULT_CONTACT_EMAIL,
  ticketPrice: it.ticketPrice === null ? "" : String(it.ticketPrice),
  priceCurrency: it.priceCurrency ?? "USD",
  segments: it.segments.map((s) => ({
    airline: s.airline,
    flightNumber: s.flightNumber,
    from: s.from,
    to: s.to,
    departDate: s.departDate,
    departTime: s.departTime ?? "",
    arriveDate: s.arriveDate ?? "",
    arriveTime: s.arriveTime ?? "",
    stops: s.stops === null ? "" : String(s.stops),
    baggage: s.baggage ?? "",
    cabin: s.cabin ?? "",
  })),
});

/** Adds empty flights up to the journey type's minimum (never removes any, never fills any in). */
export function withJourneyType(f: ItineraryForm, journeyType: JourneyType): ItineraryForm {
  const segments = [...f.segments];
  while (segments.length < minSegments(journeyType)) segments.push(emptySegmentForm());
  return { ...f, journeyType, segments };
}

// ── Validation ───────────────────────────────────────────────────────────────
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^[0-9+()\s./-]+$/;
const REFERENCE_RE = /^[A-Z0-9]{5,8}$/;
const FLIGHT_RE = /^[A-Z0-9]{2,3} ?[0-9]{1,4}[A-Z]?$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const PRICE_RE = /^\d{1,10}(\.\d{1,2})?$/;

const clean = (v: string) => v.trim().replace(/\s+/g, " ");
/** "ek  202" → "EK 202" (as the database stores it). */
export const normalFlightNumber = (v: string) => clean(v).toUpperCase();
export const normalReference = (v: string) => v.replace(/\s+/g, "").toUpperCase();
/** "1,250.50 " → "1250.50" (thousands separators and spaces dropped). */
const normalPrice = (v: string) => v.replace(/[,\s]/g, "");
/** The typed price as a number, or null when empty or not a valid amount. */
export function parsePrice(v: string): number | null {
  const p = normalPrice(v);
  return PRICE_RE.test(p) ? Number(p) : null;
}

/** A real calendar date in YYYY-MM-DD form. */
export function isIsoDate(v: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export type SegmentErrors = Partial<Record<keyof SegmentForm, string>>;
export type ItineraryErrors = {
  fields: Partial<Record<Exclude<keyof ItineraryForm, "segments">, string>>;
  /** About the list of flights as a whole (how many). */
  segmentsList?: string;
  segments: SegmentErrors[];
};

export function validateSegment(s: SegmentForm): SegmentErrors {
  const e: SegmentErrors = {};
  if (!clean(s.airline)) e.airline = "Enter the airline.";
  else if (clean(s.airline).length > 80) e.airline = "Keep the airline under 80 characters.";
  if (!clean(s.flightNumber)) e.flightNumber = "Enter the flight number.";
  else if (!FLIGHT_RE.test(normalFlightNumber(s.flightNumber))) e.flightNumber = "Use the airline code and number, e.g. EK 202.";
  if (!clean(s.from)) e.from = "Enter where the flight departs from.";
  else if (clean(s.from).length > 80) e.from = "Keep this under 80 characters.";
  if (!clean(s.to)) e.to = "Enter where the flight arrives.";
  else if (clean(s.to).length > 80) e.to = "Keep this under 80 characters.";
  else if (clean(s.from) && clean(s.from).toLowerCase() === clean(s.to).toLowerCase()) e.to = "Arrival must be different from departure.";
  if (!s.departDate) e.departDate = "Enter the departure date.";
  else if (!isIsoDate(s.departDate)) e.departDate = "Enter a valid date.";
  if (s.arriveDate && !isIsoDate(s.arriveDate)) e.arriveDate = "Enter a valid date.";
  if (s.departTime && !TIME_RE.test(s.departTime)) e.departTime = "Use 24-hour time, e.g. 09:45.";
  if (s.arriveTime && !TIME_RE.test(s.arriveTime)) e.arriveTime = "Use 24-hour time, e.g. 18:20.";
  if (!(STOP_CHOICES as readonly string[]).includes(s.stops)) e.stops = "Choose the number of stops.";
  if (s.baggage.trim().length > 200) e.baggage = "Keep baggage details under 200 characters.";
  if (s.cabin && !CABIN_CLASSES.includes(s.cabin as CabinClass)) e.cabin = "Choose a cabin class.";
  return e;
}

export function validateItinerary(f: ItineraryForm): ItineraryErrors {
  const fields: ItineraryErrors["fields"] = {};
  if (!JOURNEY_TYPES.includes(f.journeyType)) fields.journeyType = "Choose one-way, return, round-trip or multi-city.";
  if (!ITINERARY_STATUSES.includes(f.status)) fields.status = "Choose Proposed or Confirmed.";
  if (!clean(f.passengerName)) fields.passengerName = "Enter the passenger's name.";
  else if (clean(f.passengerName).length > 120) fields.passengerName = "Keep the name under 120 characters.";
  const email = f.passengerEmail.trim();
  if (email && (!EMAIL_RE.test(email) || email.length > 254)) fields.passengerEmail = "Enter a valid email, e.g. name@example.com.";
  const phone = f.passengerPhone.trim();
  if (phone && (!PHONE_RE.test(phone) || phone.length > 40 || !/\d/.test(phone))) fields.passengerPhone = "Enter a valid phone number, e.g. +971 50 123 4567.";
  const ref = normalReference(f.airlineReference);
  if (ref && !REFERENCE_RE.test(ref)) fields.airlineReference = "Use the 5–8 letters and numbers the airline gave you, e.g. X7K2QP.";
  else if (f.status === "Confirmed" && !ref) fields.airlineReference = "A confirmed itinerary needs the airline booking reference the airline gave you.";
  if (f.notes.trim().length > 2000) fields.notes = "Keep notes under 2,000 characters.";
  const contact = f.contactEmail.trim();
  if (contact && (!EMAIL_RE.test(contact) || contact.length > 254)) fields.contactEmail = "Enter a valid contact email, e.g. name@example.com.";
  const price = normalPrice(f.ticketPrice);
  if (price && !PRICE_RE.test(price)) fields.ticketPrice = "Enter the price as a number, e.g. 1250 or 1250.50.";
  if (!PRICE_CURRENCIES.includes(f.priceCurrency)) fields.priceCurrency = "Choose USD, CAD or GBP.";

  let segmentsList: string | undefined;
  const min = JOURNEY_TYPES.includes(f.journeyType) ? minSegments(f.journeyType) : 1;
  if (f.segments.length < min) {
    segmentsList = f.journeyType === "Round-trip" ? "A round trip needs at least two flights: out and back." : "A multi-city trip needs at least two flights.";
  } else if (f.segments.length > MAX_SEGMENTS) {
    segmentsList = `An itinerary can have up to ${MAX_SEGMENTS} flights.`;
  }
  return { fields, segmentsList, segments: f.segments.map(validateSegment) };
}

/** The first problem, in reading order (for a single message), or null when everything is valid. */
export function firstProblem(e: ItineraryErrors): string | null {
  const field = Object.values(e.fields).find(Boolean);
  if (field) return field;
  if (e.segmentsList) return e.segmentsList;
  for (let i = 0; i < e.segments.length; i++) {
    const msg = Object.values(e.segments[i]).find(Boolean);
    if (msg) return `Flight ${i + 1}: ${msg}`;
  }
  return null;
}

// ── Stored shape ─────────────────────────────────────────────────────────────
const orNull = (v: string) => (clean(v) ? clean(v) : null);

/** A segment exactly as the database stores it: the known keys only, empty → null. */
export function segmentRow(s: SegmentForm): ItinerarySegment {
  return {
    airline: clean(s.airline),
    flightNumber: normalFlightNumber(s.flightNumber),
    from: clean(s.from),
    to: clean(s.to),
    departDate: s.departDate,
    departTime: s.departTime || null,
    arriveDate: s.arriveDate || null,
    arriveTime: s.arriveTime || null,
    stops: s.stops === "" ? null : Number(s.stops),
    baggage: orNull(s.baggage),
    cabin: CABIN_CLASSES.includes(s.cabin as CabinClass) ? (s.cabin as CabinClass) : null,
  };
}

/** The columns written for an itinerary (code, people and timestamps are set by the database). */
export function itineraryRow(f: ItineraryForm) {
  const price = parsePrice(f.ticketPrice);
  return {
    status: f.status,
    journey_type: f.journeyType,
    passenger_name: clean(f.passengerName),
    passenger_email: f.passengerEmail.trim() || null,
    passenger_phone: orNull(f.passengerPhone),
    airline_reference: normalReference(f.airlineReference) || null,
    notes: f.notes.trim() || null,
    contact_email: f.contactEmail.trim(), // "" = cleared on purpose (migration 31)
    ticket_price: price,
    price_currency: price === null ? null : f.priceCurrency,
    segments: f.segments.map(segmentRow),
  };
}

/** Reads untrusted input (a Server Action argument) into a form: unknown fields are dropped. */
export function formFromInput(raw: unknown): ItineraryForm {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" ? v.slice(0, 4000) : "");
  const segs = Array.isArray(r.segments) ? r.segments.slice(0, MAX_SEGMENTS + 1) : [];
  return {
    status: ITINERARY_STATUSES.includes(r.status as ItineraryStatus) ? (r.status as ItineraryStatus) : ("" as ItineraryStatus),
    journeyType: JOURNEY_TYPES.includes(r.journeyType as JourneyType) ? (r.journeyType as JourneyType) : ("" as JourneyType),
    passengerName: text(r.passengerName),
    passengerEmail: text(r.passengerEmail),
    passengerPhone: text(r.passengerPhone),
    airlineReference: text(r.airlineReference),
    notes: text(r.notes),
    contactEmail: text(r.contactEmail),
    ticketPrice: text(r.ticketPrice),
    priceCurrency: PRICE_CURRENCIES.includes(r.priceCurrency as PriceCurrency) ? (r.priceCurrency as PriceCurrency) : ("" as PriceCurrency),
    segments: segs.map((x) => {
      const s = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
      return {
        airline: text(s.airline),
        flightNumber: text(s.flightNumber),
        from: text(s.from),
        to: text(s.to),
        departDate: text(s.departDate),
        departTime: text(s.departTime),
        arriveDate: text(s.arriveDate),
        arriveTime: text(s.arriveTime),
        stops: text(s.stops),
        baggage: text(s.baggage),
        cabin: text(s.cabin),
      };
    }),
  };
}

export type ItineraryRow = {
  id: string;
  code: string;
  status: ItineraryStatus;
  journey_type: JourneyType;
  passenger_name: string;
  passenger_email: string | null;
  passenger_phone: string | null;
  airline_reference: string | null;
  segments: Partial<ItinerarySegment>[] | null;
  notes: string | null;
  contact_email: string | null;
  ticket_price: number | string | null; // numeric: PostgREST sends a JSON number
  price_currency: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
};

export const ITINERARY_COLUMNS =
  "id, code, status, journey_type, passenger_name, passenger_email, passenger_phone, airline_reference, segments, notes, contact_email, ticket_price, price_currency, created_at, updated_at, created_by, updated_by";

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);

function storedPrice(price: unknown, currency: unknown): Pick<ManualItinerary, "ticketPrice" | "priceCurrency"> {
  const n = typeof price === "number" ? price : typeof price === "string" && price.trim() ? Number(price) : NaN;
  return Number.isFinite(n) && PRICE_CURRENCIES.includes(currency as PriceCurrency)
    ? { ticketPrice: n, priceCurrency: currency as PriceCurrency }
    : { ticketPrice: null, priceCurrency: null };
}

export function mapItinerary(row: ItineraryRow, nameOf: (id: string | null) => string | null = () => null): ManualItinerary {
  return {
    dbId: row.id,
    code: row.code,
    status: row.status,
    journeyType: row.journey_type,
    passengerName: row.passenger_name,
    passengerEmail: row.passenger_email,
    passengerPhone: row.passenger_phone,
    airlineReference: row.airline_reference,
    segments: (row.segments ?? []).map((s) => ({
      airline: str(s.airline) ?? "",
      flightNumber: str(s.flightNumber) ?? "",
      from: str(s.from) ?? "",
      to: str(s.to) ?? "",
      departDate: str(s.departDate) ?? "",
      departTime: str(s.departTime),
      arriveDate: str(s.arriveDate),
      arriveTime: str(s.arriveTime),
      stops: typeof s.stops === "number" ? s.stops : null,
      baggage: str(s.baggage),
      cabin: CABIN_CLASSES.includes(s.cabin as CabinClass) ? (s.cabin as CabinClass) : null,
    })),
    notes: row.notes,
    contactEmail: typeof row.contact_email === "string" ? row.contact_email : null,
    ...storedPrice(row.ticket_price, row.price_currency),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    createdByName: nameOf(row.created_by),
    updatedByName: nameOf(row.updated_by),
  };
}

// ── Display ──────────────────────────────────────────────────────────────────
/** "USD 1,250.00": the currency code, not a symbol ($ is the same for USD and CAD). Null when there's no price. */
export function priceLabel(price: number | null | undefined, currency: PriceCurrency | null | undefined) {
  if (price === null || price === undefined || !currency) return null;
  return `${currency} ${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(price)}`;
}
/** A Proposed itinerary's price can still change, so it's labelled as quoted. */
export const priceHeading = (status: ItineraryStatus) => (status === "Confirmed" ? "Ticket price" : "Quoted ticket price");
export const stopsLabel = (n: number | null) => (n === null ? NOT_PROVIDED : n === 0 ? "Non-stop" : n === 1 ? "1 stop" : `${n} stops`);

/** "2027-01-15" → "Fri 15 Jan 2027"; no date → "Not provided". */
export const itineraryDate = (d: string | null) =>
  d && isIsoDate(d)
    ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })
    : NOT_PROVIDED;

/** "DXB → LHR → DXB" from the flights, in order. */
export function routeSummary(segments: Pick<ItinerarySegment, "from" | "to">[]) {
  const stops: string[] = [];
  for (const s of segments) {
    if (!stops.length || stops[stops.length - 1] !== s.from) stops.push(s.from);
    stops.push(s.to);
  }
  return stops.filter(Boolean).join(" → ");
}
