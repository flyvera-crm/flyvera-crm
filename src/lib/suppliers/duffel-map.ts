// Translation between the CRM and Duffel's API (v2), in both directions. Pure and unit-tested: no network,
// no secrets. Every value shown or stored comes from Duffel's own response; nothing is filled in. Anything
// Duffel didn't send stays empty, and an offer missing what the CRM needs is dropped, not repaired.

import type { OfferSegment, SupplierOffer } from "@/lib/flight-suppliers";

export const DUFFEL_NAME = "Duffel";
export const MAX_STORED_OFFERS = 50;

/* ── Saved search → Duffel offer request ──────────────────────────────────── */

/** The saved search, as read from flight_searches (as the signed-in user). */
export type SearchForDuffel = {
  origin: string;
  destination: string;
  depart_on: string;
  return_on: string | null;
  adults: number;
  children: number;
  infants: number;
  cabin: string;
  request: unknown;
};

const CABIN: Record<string, string> = { Economy: "economy", "Premium economy": "premium_economy", Business: "business", First: "first" };
const MAX_CONNECTIONS: Record<string, number> = { "Direct only": 0, "Up to 1 stop": 1, "Up to 2 stops": 2, Any: 2 };
const IATA_RE = /^[A-Z]{3}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export type OfferRequestBody = {
  data: {
    slices: { origin: string; destination: string; departure_date: string }[];
    passengers: ({ type: "adult" } | { age: number })[];
    cabin_class: string;
    max_connections?: number;
  };
};

/**
 * Builds Duffel's offer request from a saved search, or says what's missing. Duffel needs the age of every
 * passenger under 18, which the saved search doesn't hold, so the agent gives children's (2–11) and
 * infants' (0–1) ages when searching.
 */
export function offerRequestFromSearch(
  s: SearchForDuffel,
  ages: { children: number[]; infants: number[] },
  today: string,
): { ok: true; body: OfferRequestBody; notSent: string[] } | { ok: false; problem: string } {
  const r = (s.request && typeof s.request === "object" && !Array.isArray(s.request) ? s.request : {}) as Record<string, unknown>;
  if (!IATA_RE.test(s.origin) || !IATA_RE.test(s.destination) || !DATE_RE.test(s.depart_on)) return { ok: false, problem: "This search is missing its route or date." };
  if (s.depart_on < today) return { ok: false, problem: "The departure date has passed: save a new search with new dates." };

  const slices = [{ origin: s.origin, destination: s.destination, departure_date: s.depart_on }];
  const further = Array.isArray(r.further_legs) ? r.further_legs : [];
  for (const l of further) {
    const leg = (l && typeof l === "object" ? l : {}) as Record<string, unknown>;
    const o = typeof leg.origin === "string" ? leg.origin : "";
    const d = typeof leg.destination === "string" ? leg.destination : "";
    const on = typeof leg.depart_on === "string" ? leg.depart_on : "";
    if (!IATA_RE.test(o) || !IATA_RE.test(d) || !DATE_RE.test(on) || on < slices[slices.length - 1].departure_date) {
      return { ok: false, problem: "One of the further flights is incomplete: save the search again." };
    }
    slices.push({ origin: o, destination: d, departure_date: on });
  }
  if (s.return_on) {
    if (further.length) return { ok: false, problem: "A search can't be both a return and a multi-city trip." };
    if (!DATE_RE.test(s.return_on) || s.return_on < s.depart_on) return { ok: false, problem: "The return date is invalid." };
    slices.push({ origin: s.destination, destination: s.origin, departure_date: s.return_on });
  }

  if (ages.children.length !== s.children) return { ok: false, problem: `Enter the age of each child (${s.children}).` };
  if (ages.infants.length !== s.infants) return { ok: false, problem: `Enter the age of each infant (${s.infants}).` };
  if (ages.children.some((a) => !Number.isInteger(a) || a < 2 || a > 11)) return { ok: false, problem: "A child is 2 to 11 years old." };
  if (ages.infants.some((a) => !Number.isInteger(a) || a < 0 || a > 1)) return { ok: false, problem: "An infant is under 2 (age 0 or 1)." };
  if (s.adults < 1 || s.adults > 9 || s.infants > s.adults) return { ok: false, problem: "The passenger numbers are invalid." };

  const cabin = CABIN[s.cabin];
  if (!cabin) return { ok: false, problem: "This search has no valid cabin." };
  const body: OfferRequestBody = {
    data: {
      slices,
      passengers: [
        ...Array.from({ length: s.adults }, () => ({ type: "adult" as const })),
        ...ages.children.map((age) => ({ age })),
        ...ages.infants.map((age) => ({ age })),
      ],
      cabin_class: cabin,
    },
  };
  const stops = typeof r.stops === "string" ? r.stops : "";
  if (stops in MAX_CONNECTIONS) body.data.max_connections = MAX_CONNECTIONS[stops];

  // Preferences Duffel's search doesn't take: shown to the agent so nobody assumes they were applied.
  const notSent: string[] = [];
  if (Array.isArray(r.via) && r.via.length) notSent.push("Connection airports");
  const times = (r.time_preferences && typeof r.time_preferences === "object" ? r.time_preferences : {}) as Record<string, unknown>;
  if (times.outbound || times.return) notSent.push("Time of day");
  if (r.max_connection_hours) notSent.push("Maximum connection time");
  if (r.baggage_requested) notSent.push("Baggage needs (check each offer's baggage)");
  if (Array.isArray(r.fare_conditions_requested) && r.fare_conditions_requested.length) notSent.push("Fare conditions (check each offer's conditions)");
  return { ok: true, body, notSent };
}

/* ── Duffel offer → CRM offer ─────────────────────────────────────────────── */

type J = Record<string, unknown>;
const obj = (v: unknown): J => (v && typeof v === "object" && !Array.isArray(v) ? (v as J) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown, max = 120) => (typeof v === "string" ? v.slice(0, max) : null);
const amount = (v: unknown) => (typeof v === "string" && /^\d+(\.\d+)?$/.test(v) ? Number(v) : typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
const code = (v: unknown, len: number) => {
  const s = typeof v === "string" ? v.trim().toUpperCase() : "";
  return new RegExp(`^[A-Z0-9]{${len}}$`).test(s) ? s : null;
};

export type DuffelSegment = {
  marketingCarrier: string | null;
  marketingCarrierName: string | null;
  flightNumber: string | null;
  operatingCarrier: string | null;
  operatingCarrierName: string | null;
  origin: string | null;
  originName: string | null;
  originTerminal: string | null;
  destination: string | null;
  destinationName: string | null;
  destinationTerminal: string | null;
  departingAt: string | null;
  arrivingAt: string | null;
  duration: string | null;
  aircraft: string | null;
  technicalStops: number;
  cabin: string | null; // cabin marketing name for the first passenger, as Duffel returned it
};
export type DuffelSlice = { origin: string | null; destination: string | null; duration: string | null; fareBrand: string | null; segments: DuffelSegment[] };
export type DuffelBaggage = { slice: number; segment: number; passengerId: string | null; items: { type: string; quantity: number }[] };

/** What is stored in flight_offers for one Duffel offer, plus the common SupplierOffer used for checks. */
export type MappedOffer = {
  offer: SupplierOffer;
  row: {
    provider: string;
    provider_offer_id: string;
    validating_carrier: string | null;
    base_amount: number;
    tax_amount: number;
    currency: string;
    itinerary: J;
    expires_at: string | null;
    fetched_at: string;
    fare_brand: string | null;
    refundable: boolean | null;
    changeable: boolean | null;
    stops: number;
    baggage: DuffelBaggage[];
    fare_rules: J;
    raw: J;
    test_mode: boolean;
  };
  total: number;
};

const isoDuration = /^P(T?\d+[DHMS])+/;

function mapSegment(sg: J): DuffelSegment {
  const mk = obj(sg.marketing_carrier);
  const op = obj(sg.operating_carrier);
  const o = obj(sg.origin);
  const d = obj(sg.destination);
  const pax = obj(arr(sg.passengers)[0]);
  return {
    marketingCarrier: code(mk.iata_code, 2),
    marketingCarrierName: text(mk.name),
    flightNumber: text(sg.marketing_carrier_flight_number, 8),
    operatingCarrier: code(op.iata_code, 2),
    operatingCarrierName: text(op.name),
    origin: code(o.iata_code, 3),
    originName: text(o.name),
    originTerminal: text(sg.origin_terminal, 10),
    destination: code(d.iata_code, 3),
    destinationName: text(d.name),
    destinationTerminal: text(sg.destination_terminal, 10),
    departingAt: text(sg.departing_at, 40),
    arrivingAt: text(sg.arriving_at, 40),
    duration: typeof sg.duration === "string" && isoDuration.test(sg.duration) ? sg.duration : null,
    aircraft: text(obj(sg.aircraft).name),
    technicalStops: arr(sg.stops).length,
    cabin: text(pax.cabin_class_marketing_name) ?? text(pax.cabin_class),
  };
}

/**
 * Maps one Duffel offer. Returns null when Duffel didn't send what the CRM needs (ID, total, currency,
 * flights): such an offer is never shown. Test mode is taken from Duffel's own `live_mode` flag.
 */
export function mapDuffelOffer(o: unknown, fetchedAt: string): MappedOffer | null {
  const x = obj(o);
  const id = text(x.id, 200);
  const total = amount(x.total_amount);
  const currency = code(x.total_currency, 3);
  if (!id || total === null || !currency || x.live_mode !== false) return null;

  // The base / tax split only when Duffel gives both in the offer's currency and they add up; otherwise
  // the whole total is stored as the fare (the total, which is what is shown, is always Duffel's).
  const base = amount(x.base_amount);
  const tax = amount(x.tax_amount);
  const split = base !== null && tax !== null && x.base_currency === currency && x.tax_currency === currency && Math.abs(base + tax - total) < 0.005;

  const slices: DuffelSlice[] = arr(x.slices).map((sl) => {
    const s = obj(sl);
    return {
      origin: code(obj(s.origin).iata_code, 3),
      destination: code(obj(s.destination).iata_code, 3),
      duration: typeof s.duration === "string" ? s.duration : null,
      fareBrand: text(s.fare_brand_name, 60),
      segments: arr(s.segments).map((sg) => mapSegment(obj(sg))),
    };
  });
  const segments: OfferSegment[] = slices.flatMap((s) =>
    s.segments.map((g) => ({
      carrier: g.marketingCarrier ?? "",
      flightNumber: g.flightNumber ?? "",
      origin: g.origin ?? "",
      destination: g.destination ?? "",
      departsAt: g.departingAt ?? "",
      arrivesAt: g.arrivingAt ?? "",
      operatingCarrier: g.operatingCarrier ?? undefined,
    })),
  );
  const baggage: DuffelBaggage[] = arr(x.slices).flatMap((sl, i) =>
    arr(obj(sl).segments).flatMap((sg, j) =>
      arr(obj(sg).passengers).map((p) => ({
        slice: i,
        segment: j,
        passengerId: text(obj(p).passenger_id, 80),
        items: arr(obj(p).baggages)
          .map((b) => ({ type: text(obj(b).type, 20) ?? "", quantity: typeof obj(b).quantity === "number" ? (obj(b).quantity as number) : -1 }))
          .filter((b) => b.type && b.quantity >= 0),
      })),
    ),
  );
  const conditions = obj(x.conditions);
  const allowed = (c: unknown) => (typeof obj(c).allowed === "boolean" ? (obj(c).allowed as boolean) : null);
  const owner = obj(x.owner);
  const fareBrands = [...new Set(slices.map((s) => s.fareBrand).filter((b): b is string => !!b))];
  const stops = Math.min(6, Math.max(0, ...slices.map((s) => s.segments.length - 1 + s.segments.reduce((n, g) => n + g.technicalStops, 0))));
  const { available_services: _services, ...raw } = x;
  void _services;

  const offer: SupplierOffer = {
    supplier: DUFFEL_NAME,
    supplierOfferId: id,
    fetchedAt,
    expiresAt: text(x.expires_at, 40) ?? undefined,
    validatingCarrier: code(owner.iata_code, 2) ?? undefined,
    baseAmount: split ? base! : total,
    taxAmount: split ? tax! : 0,
    currency,
    segments,
    fareBrand: fareBrands.join(" / ") || undefined,
    refundable: allowed(conditions.refund_before_departure) ?? undefined,
    changeable: allowed(conditions.change_before_departure) ?? undefined,
    baggage,
    fareRules: conditions,
    raw,
  };
  return {
    offer,
    total,
    row: {
      provider: DUFFEL_NAME,
      provider_offer_id: id,
      validating_carrier: offer.validatingCarrier ?? null,
      base_amount: offer.baseAmount,
      tax_amount: offer.taxAmount,
      currency,
      itinerary: {
        owner: { iata_code: code(owner.iata_code, 2), name: text(owner.name) },
        slices,
        passengers: arr(x.passengers).map((p) => ({ id: text(obj(p).id, 80), type: text(obj(p).type, 30), age: typeof obj(p).age === "number" ? obj(p).age : null })),
        price_breakdown: split,
        total_amount: total,
        payment_requirements: obj(x.payment_requirements),
        passenger_identity_documents_required: x.passenger_identity_documents_required === true,
      },
      expires_at: offer.expiresAt ?? null,
      fetched_at: fetchedAt,
      fare_brand: offer.fareBrand?.slice(0, 60) ?? null,
      refundable: offer.refundable ?? null,
      changeable: offer.changeable ?? null,
      stops,
      baggage,
      fare_rules: { offer: conditions, slices: arr(x.slices).map((sl) => obj(obj(sl).conditions)) },
      raw,
      test_mode: true,
    },
  };
}

/* ── Errors ───────────────────────────────────────────────────────────────── */

export type DuffelErrorInfo = { status?: number; code?: string | null; title?: string | null; message?: string | null; requestId?: string | null };

/** What the agent is told. Duffel's own message is kept short; nothing secret is ever part of it. */
export function duffelErrorMessage(e: DuffelErrorInfo): string {
  const said = (e.message || e.title || "").replace(/\s+/g, " ").trim().slice(0, 160);
  if (e.status === undefined) return "Duffel didn't respond. Try again in a moment.";
  if (e.status === 401 || e.status === 403) return "Duffel refused the connection: ask your admin to check the Duffel test token.";
  if (e.status === 429) return "Too many Duffel requests right now. Try again in a minute.";
  if (e.status >= 500) return "Duffel had a problem. Try again in a moment.";
  if (e.code === "offer_no_longer_available") return "This offer is no longer available. Search again.";
  return said ? `Duffel couldn't do this: ${said}` : "Duffel couldn't do this request.";
}

/** One log line: status, Duffel's error code, request ID and a short message. Never the token. */
export function duffelErrorLog(e: DuffelErrorInfo) {
  const message = (e.message ?? "").replace(/duffel_(?:test|live)_[\w-]+/g, "[redacted]").replace(/\s+/g, " ").trim().slice(0, 200);
  return `status=${e.status ?? "none"} code=${e.code ?? "none"} request_id=${e.requestId ?? "none"} message="${message}"`;
}

/* ── Stored offer → what the Flights page shows ───────────────────────────── */

export type OfferRow = {
  id: string;
  provider: string;
  provider_offer_id: string;
  validating_carrier: string | null;
  base_amount: number | string;
  tax_amount: number | string;
  total_amount: number | string;
  currency: string;
  itinerary: unknown;
  expires_at: string | null;
  fetched_at: string;
  fare_brand: string | null;
  refundable: boolean | null;
  changeable: boolean | null;
  stops: number | null;
  baggage: unknown;
  fare_rules: unknown;
  test_mode: boolean;
};

export type OfferView = {
  id: string;
  providerOfferId: string;
  testMode: boolean;
  total: number;
  currency: string;
  breakdown: { base: number; tax: number } | null;
  airline: string; // owner name and code, as Duffel returned them
  carriers: string[]; // every marketing / operating carrier code, for the airline filter
  slices: DuffelSlice[];
  stops: number | null;
  fareBrand: string | null;
  conditions: { label: string; value: string }[];
  baggage: { slice: number; lines: string[] }[];
  expiresAt: string | null;
  fetchedAt: string;
  payment: { requiresInstantPayment: boolean | null; priceGuaranteeExpiresAt: string | null; paymentRequiredBy: string | null };
  identityDocumentsRequired: boolean;
  priceChecks: { at: string; total: number; currency: string }[];
  passengers: { id: string; type: string | null; age: number | null }[];
  firstDeparture: string | null; // YYYY-MM-DD, local date of the first flight
  lastDeparture: string | null;
};

const PAX_LABEL = (p: J, i: number) => {
  const type = typeof p.type === "string" ? p.type.replace(/_/g, " ") : typeof p.age === "number" ? `age ${p.age}` : "passenger";
  return `Passenger ${i + 1} (${type})`;
};

function conditionText(c: unknown) {
  const x = obj(c);
  if (typeof x.allowed !== "boolean") return "Not stated by Duffel";
  if (!x.allowed) return "Not allowed";
  const fee = amount(x.penalty_amount);
  const cur = code(x.penalty_currency, 3);
  return fee !== null && cur ? (fee === 0 ? "Allowed, no penalty" : `Allowed, penalty ${cur} ${fee.toLocaleString("en-US", { minimumFractionDigits: 2 })}`) : "Allowed (penalty not stated)";
}

/** What the page shows for one stored offer: only what Duffel returned, with "not stated" where it didn't. */
export function offerView(row: OfferRow): OfferView {
  const it = obj(row.itinerary);
  const slices = arr(it.slices).map((s) => s as DuffelSlice);
  const owner = obj(it.owner);
  const passengers = arr(it.passengers).map(obj);
  const paxIndex = new Map(passengers.map((p, i) => [p.id, i]));
  const total = Number(row.total_amount);
  const carriers = [
    ...new Set(
      [row.validating_carrier, ...slices.flatMap((s) => arr(s.segments).flatMap((g) => [obj(g).marketingCarrier, obj(g).operatingCarrier]))].filter(
        (c): c is string => typeof c === "string" && /^[A-Z0-9]{2}$/.test(c),
      ),
    ),
  ];
  const rules = obj(obj(row.fare_rules).offer);
  const bags = arr(row.baggage).map(obj);
  const baggage = slices.map((_, i) => {
    const firstSegment = bags.filter((b) => b.slice === i && b.segment === 0);
    const lines = firstSegment.map((b) => {
      const n = paxIndex.get(b.passengerId) ?? 0;
      const items = arr(b.items).map(obj).map((x) => `${x.quantity} × ${String(x.type).replace(/_/g, " ")}`);
      return `${PAX_LABEL(passengers[n] ?? {}, n)}: ${items.length ? items.join(", ") : "no baggage included"}`;
    });
    return { slice: i, lines: lines.length ? lines : ["Not stated by Duffel"] };
  });
  return {
    id: row.id,
    providerOfferId: row.provider_offer_id,
    testMode: row.test_mode,
    total,
    currency: row.currency,
    breakdown: it.price_breakdown === true ? { base: Number(row.base_amount), tax: Number(row.tax_amount) } : null,
    airline: [text(owner.name), code(owner.iata_code, 2)].filter(Boolean).join(" · ") || "Not stated by Duffel",
    carriers,
    slices,
    stops: row.stops,
    fareBrand: row.fare_brand,
    conditions: [
      { label: "Refund before departure", value: conditionText(rules.refund_before_departure) },
      { label: "Change before departure", value: conditionText(rules.change_before_departure) },
    ],
    baggage,
    expiresAt: row.expires_at,
    fetchedAt: row.fetched_at,
    payment: {
      requiresInstantPayment: typeof obj(it.payment_requirements).requires_instant_payment === "boolean" ? (obj(it.payment_requirements).requires_instant_payment as boolean) : null,
      priceGuaranteeExpiresAt: text(obj(it.payment_requirements).price_guarantee_expires_at, 40),
      paymentRequiredBy: text(obj(it.payment_requirements).payment_required_by, 40),
    },
    identityDocumentsRequired: it.passenger_identity_documents_required === true,
    priceChecks: priceChecksOf(it),
    passengers: passengers
      .filter((p) => typeof p.id === "string")
      .map((p) => ({ id: p.id as string, type: typeof p.type === "string" ? p.type : null, age: typeof p.age === "number" ? p.age : null })),
    firstDeparture: departures(slices)[0] ?? null,
    lastDeparture: departures(slices).at(-1) ?? null,
  };
}

const departures = (slices: DuffelSlice[]) =>
  slices
    .map((s) => arr(s.segments)[0])
    .map((g) => obj(g).departingAt)
    .filter((d): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}/.test(d))
    .map((d) => d.slice(0, 10));

/* ── Price check: the latest version of an offer from Duffel ──────────────── */

export type PriceCheck = { at: string; total: number; currency: string };
const MAX_PRICE_CHECKS = 10;

function priceChecksOf(itinerary: J): PriceCheck[] {
  return arr(itinerary.price_checks)
    .map(obj)
    .filter((c) => typeof c.at === "string" && typeof c.total === "number" && typeof c.currency === "string")
    .map((c) => ({ at: c.at as string, total: c.total as number, currency: c.currency as string }))
    .slice(-MAX_PRICE_CHECKS);
}

export type PriceCheckOutcome =
  | { kind: "same"; total: number; currency: string }
  | { kind: "changed"; before: { total: number; currency: string }; now: { total: number; currency: string } }
  | { kind: "gone"; message: string };

/**
 * Compares the stored offer with Duffel's latest version of it. `fresh` is the mapped latest offer (null when
 * Duffel's answer was incomplete). The stored row is replaced by the latest version, keeping a short history
 * of every check. A different offer ID is never accepted as the same offer.
 */
export function priceCheck(stored: OfferRow, fresh: MappedOffer | null, checkedAt: string): { outcome: PriceCheckOutcome; row: MappedOffer["row"] | null } {
  if (!fresh) return { outcome: { kind: "gone", message: "Duffel's latest version of this offer is incomplete, so it can't be used. Search again." }, row: null };
  if (fresh.row.provider_offer_id !== stored.provider_offer_id) {
    return { outcome: { kind: "gone", message: "Duffel returned a different offer. Search again." }, row: null };
  }
  const before = { total: Number(stored.total_amount), currency: stored.currency };
  const now = { total: fresh.total, currency: fresh.row.currency };
  const history = [...priceChecksOf(obj(stored.itinerary)), { at: checkedAt, ...now }].slice(-MAX_PRICE_CHECKS);
  const row = { ...fresh.row, itinerary: { ...fresh.row.itinerary, price_checks: history } };
  const same = before.currency === now.currency && Math.abs(before.total - now.total) < 0.005;
  return { outcome: same ? { kind: "same", ...now } : { kind: "changed", before, now }, row };
}
