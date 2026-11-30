// Duffel TEST ORDERS: passenger checks, the order request, and what is kept afterwards. Pure and unit-tested.
//
// Rules:
//  • Fictional test passengers only. Contact e-mail must use a domain reserved for examples
//    (example.com / .org / .net, RFC 2606), so a real customer's address can't be used; names that match
//    the saved search's linked lead / customer are refused.
//  • Passenger details go to Duffel's TEST environment only. They are never stored in the CRM or logged:
//    sanitizeOrder() removes them from Duffel's response before the record is written.
//  • Offers that need passport / ID documents are refused: no passport details, real or fictional, are
//    entered in the CRM.
//  • The record is always TEST: a Duffel test booking reference or document is never a real PNR or ticket.

export const TITLES = ["mr", "ms", "mrs", "miss", "dr"] as const;
export const GENDERS = ["m", "f"] as const;
const NAME_RE = /^[A-Za-z][A-Za-z' -]{0,39}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /^[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)*example\.(?:com|org|net)$/i;
const PHONE_RE = /^\+[1-9]\d{6,14}$/;

/** What the agent types for each passenger (all strings, as in a form). */
export type TestPassengerInput = { title: string; givenName: string; familyName: string; bornOn: string; gender: string };
/** The contact used for every passenger of a test order (fictional). */
export type TestContactInput = { email: string; phone: string };
/** A passenger as Duffel's offer lists them. */
export type OfferPassenger = { id: string; type: string | null; age: number | null };

export type DuffelOrderPassenger = {
  id: string;
  title: string;
  given_name: string;
  family_name: string;
  born_on: string;
  gender: string;
  email: string;
  phone_number: string;
  infant_passenger_id?: string;
};

const isRealDate = (s: string) => DATE_RE.test(s) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
/** Whole years between a date of birth and a day. */
export function ageOn(bornOn: string, day: string) {
  const [by, bm, bd] = bornOn.split("-").map(Number);
  const [y, m, d] = day.split("-").map(Number);
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}
const isInfant = (p: OfferPassenger) => p.type === "infant_without_seat" || (p.age !== null && p.age < 2);
const isAdult = (p: OfferPassenger) => p.type === "adult" && p.age === null;
const fold = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");

export type PassengerErrors = { passengers: Partial<Record<keyof TestPassengerInput, string>>[]; contact: Partial<Record<keyof TestContactInput, string>>; form?: string };

/**
 * Checks the fictional test passengers against the offer's passengers (same number and order: adults, then
 * children and infants by age). Returns Duffel's order passengers, or the problems found per field.
 */
export function validateTestPassengers(
  input: { passengers: TestPassengerInput[]; contact: TestContactInput },
  offerPassengers: OfferPassenger[],
  travel: { firstDeparture: string; lastDeparture: string; today: string },
  linkedNames: string[] = [],
): { ok: true; passengers: DuffelOrderPassenger[] } | { ok: false; errors: PassengerErrors } {
  const errors: PassengerErrors = { passengers: offerPassengers.map(() => ({})), contact: {} };
  let bad = false;
  /** Records a problem on one field and marks the whole form as not ready. */
  const flag = <T extends Record<string, string | undefined>>(target: T, key: keyof T, message: string) => {
    (target as Record<string, string>)[key as string] = message;
    bad = true;
  };
  if (!Array.isArray(input.passengers) || input.passengers.length !== offerPassengers.length) {
    return { ok: false, errors: { ...errors, form: `Enter all ${offerPassengers.length} passengers of this offer.` } };
  }
  const blocked = new Set(linkedNames.flatMap((n) => fold(n).split(/[^a-z']+/)).filter((p) => p.length >= 3));

  const email = (input.contact?.email ?? "").trim();
  const phone = (input.contact?.phone ?? "").replace(/[\s()-]/g, "");
  if (!EMAIL_RE.test(email)) flag(errors.contact, "email", "Use a fictional address at example.com (e.g. test.passenger@example.com).");
  if (!PHONE_RE.test(phone)) flag(errors.contact, "phone", "International format, e.g. +12125550123 (a number reserved for fiction).");

  const out: DuffelOrderPassenger[] = [];
  offerPassengers.forEach((op, i) => {
    const p = input.passengers[i] ?? ({} as TestPassengerInput);
    const e = errors.passengers[i];
    const given = (p.givenName ?? "").trim().replace(/\s+/g, " ");
    const family = (p.familyName ?? "").trim().replace(/\s+/g, " ");
    if (!(TITLES as readonly string[]).includes(p.title)) flag(e, "title", "Choose a title.");
    if (!(GENDERS as readonly string[]).includes(p.gender)) flag(e, "gender", "Choose m or f, as Duffel requires.");
    if (!NAME_RE.test(given)) flag(e, "givenName", "Letters, spaces, hyphens and apostrophes (Latin alphabet), up to 40.");
    if (!NAME_RE.test(family)) flag(e, "familyName", "Letters, spaces, hyphens and apostrophes (Latin alphabet), up to 40.");
    if (!e.givenName && !e.familyName && [given, family].some((n) => fold(n).split(/[^a-z']+/).some((part) => blocked.has(part)))) {
      flag(e, "familyName", "This matches the linked lead or customer: use a fictional test passenger.");
    }
    const born = (p.bornOn ?? "").trim();
    if (!isRealDate(born) || born >= travel.today) flag(e, "bornOn", "Enter a date of birth in the past.");
    else if (isAdult(op) && ageOn(born, travel.firstDeparture) < 18) flag(e, "bornOn", "An adult must be 18 or over on the departure date.");
    else if (op.age !== null && ![ageOn(born, travel.firstDeparture), ageOn(born, travel.lastDeparture)].includes(op.age)) {
      flag(e, "bornOn", `This passenger was searched as age ${op.age}: the date of birth must match that age when travelling.`);
    }
    out.push({ id: op.id, title: p.title, given_name: given, family_name: family, born_on: born, gender: p.gender, email, phone_number: phone });
  });

  // Each infant (on a lap) travels with its own adult.
  const adults = out.filter((_, i) => isAdult(offerPassengers[i]));
  const infants = out.filter((_, i) => isInfant(offerPassengers[i]));
  if (infants.length > adults.length) return { ok: false, errors: { ...errors, form: "Each infant needs its own adult." } };
  infants.forEach((inf, i) => (adults[i].infant_passenger_id = inf.id));

  return bad ? { ok: false, errors } : { ok: true, passengers: out };
}

/** Duffel's order request: a hold when the offer allows it, otherwise instant from the test balance. */
export function orderBody(args: { offerId: string; passengers: DuffelOrderPassenger[]; requiresInstantPayment: boolean; totalAmount: string; currency: string }) {
  const type = args.requiresInstantPayment ? ("instant" as const) : ("hold" as const);
  return {
    type,
    body: {
      data: {
        type,
        selected_offers: [args.offerId],
        passengers: args.passengers,
        ...(type === "instant" ? { payments: [{ type: "balance", amount: args.totalAmount, currency: args.currency }] } : {}),
        metadata: { source: "flyvera-crm", mode: "test" },
      },
    },
  };
}

/** Passenger and contact fields that must never be stored, wherever they appear in Duffel's response. */
const PERSONAL_KEYS = new Set([
  "given_name", "family_name", "born_on", "email", "phone_number", "title", "gender", "identity_documents",
  "loyalty_programme_accounts", "name", "user_id", "user", "contact",
]);
const KEEP_NAME_PARENTS = new Set(["owner", "marketing_carrier", "operating_carrier", "origin", "destination", "aircraft", "city", "airport"]);

/** Duffel's order without any passenger or contact details (airline / airport names are kept). */
export function sanitizeOrder(value: unknown, parent = ""): unknown {
  if (Array.isArray(value)) return value.map((v) => sanitizeOrder(v, parent));
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (PERSONAL_KEYS.has(k) && !(k === "name" && KEEP_NAME_PARENTS.has(parent))) continue;
    out[k] = sanitizeOrder(v, k);
  }
  return out;
}

const text = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : null);
const amount = (v: unknown) => (typeof v === "string" && /^\d+(\.\d+)?$/.test(v) ? Number(v) : null);

/** The supplier_test_orders row for Duffel's order (TEST). Returns null if Duffel's answer lacks an order ID. */
export function testOrderRecord(order: Record<string, unknown>, ctx: { organizationId: string; searchId: string; offerRowId: string; createdBy: string; type: "hold" | "instant" }) {
  const id = text(order.id);
  if (!id || order.live_mode !== false) return null;
  const ref = text(order.booking_reference, 20);
  const documents = (Array.isArray(order.documents) ? order.documents : []).map((d) => {
    const x = (d && typeof d === "object" ? d : {}) as Record<string, unknown>;
    return { type: text(x.type, 40), unique_identifier: text(x.unique_identifier, 40), test: true };
  });
  const awaiting = ((order.payment_status ?? {}) as Record<string, unknown>).awaiting_payment === true;
  return {
    organization_id: ctx.organizationId,
    search_id: ctx.searchId,
    offer_id: ctx.offerRowId,
    provider: "Duffel",
    provider_order_id: id,
    order_type: ctx.type,
    status: ctx.type === "hold" || awaiting ? "Held" : "Confirmed",
    booking_reference: ref && /^[A-Za-z0-9]{1,20}$/.test(ref) ? ref : null,
    documents,
    total_amount: amount(order.total_amount),
    currency: typeof order.total_currency === "string" && /^[A-Z]{3}$/.test(order.total_currency) ? order.total_currency : null,
    test_mode: true,
    raw: sanitizeOrder(order) as Record<string, unknown>,
    created_by: ctx.createdBy,
  };
}

/* ── What the Test Orders section shows ───────────────────────────────────── */

export type TestOrderRow = {
  id: string;
  provider_order_id: string;
  order_type: string;
  status: string;
  booking_reference: string | null;
  documents: unknown;
  total_amount: number | string | null;
  currency: string | null;
  test_mode: boolean;
  raw: unknown;
  created_at: string;
  created_by: string | null;
  search_id: string;
  offer_id: string | null;
};

export type TestOrderView = {
  id: string;
  duffelOrderId: string;
  type: "Hold" | "Instant";
  status: string;
  bookingReference: string | null; // Duffel TEST reference: never a real airline PNR
  documents: { type: string; identifier: string }[]; // Duffel TEST documents: never real tickets
  total: number | null;
  currency: string | null;
  createdAt: string;
  createdBy: string;
  route: string;
  flights: string[];
  paymentStatus: string;
  paymentRequiredBy: string | null;
  availableActions: string[];
  itineraryAvailable: boolean; // a SAMPLE itinerary PDF can be made (TEST order with flights)
};

export function testOrderView(row: TestOrderRow, opts: { names?: Map<string, string>; route?: string } = {}): TestOrderView {
  const raw = (row.raw && typeof row.raw === "object" ? row.raw : {}) as Record<string, unknown>;
  const pay = (raw.payment_status && typeof raw.payment_status === "object" ? raw.payment_status : {}) as Record<string, unknown>;
  const slices = Array.isArray(raw.slices) ? raw.slices : [];
  const flights = slices.flatMap((s) =>
    (Array.isArray((s as Record<string, unknown>)?.segments) ? ((s as Record<string, unknown>).segments as Record<string, unknown>[]) : []).map((g) => {
      const mk = (g.marketing_carrier ?? {}) as Record<string, unknown>;
      const o = (g.origin ?? {}) as Record<string, unknown>;
      const d = (g.destination ?? {}) as Record<string, unknown>;
      return `${text(mk.iata_code, 2) ?? "?"}${text(g.marketing_carrier_flight_number, 8) ?? ""} ${text(o.iata_code, 3) ?? "?"}→${text(d.iata_code, 3) ?? "?"} ${text(g.departing_at, 16)?.replace("T", " ") ?? ""}`.trim();
    }),
  );
  return {
    id: row.id,
    duffelOrderId: row.provider_order_id,
    type: row.order_type === "hold" ? "Hold" : "Instant",
    status: row.status,
    bookingReference: row.booking_reference,
    documents: (Array.isArray(row.documents) ? row.documents : [])
      .map((d) => d as Record<string, unknown>)
      .filter((d) => typeof d?.unique_identifier === "string")
      .map((d) => ({ type: String(d.type ?? "document").replace(/_/g, " "), identifier: String(d.unique_identifier) })),
    total: row.total_amount === null ? null : Number(row.total_amount),
    currency: row.currency,
    createdAt: row.created_at,
    createdBy: (row.created_by && opts.names?.get(row.created_by)) || "Unknown",
    route: opts.route ?? "",
    flights,
    paymentStatus: pay.awaiting_payment === true ? "Awaiting payment (held)" : pay.awaiting_payment === false ? "Paid from Duffel test balance" : "Not stated by Duffel",
    paymentRequiredBy: text(pay.payment_required_by, 40),
    availableActions: (Array.isArray(raw.available_actions) ? raw.available_actions : []).filter((a): a is string => typeof a === "string").slice(0, 6),
    itineraryAvailable: row.test_mode === true && flights.length > 0,
  };
}
