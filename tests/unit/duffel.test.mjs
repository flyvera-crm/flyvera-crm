// Duffel, test mode only (Phase A: search and show offers). No network: Duffel is replaced by a fake
// `fetch` here. The sample offer below exists ONLY in this test file, shaped like Duffel's API docs; the
// app itself never contains or shows sample offers.
// Run with: npm run test:unit
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createOfferRequest, duffelDiagnostic, duffelRequest, duffelStatus, getOffer } from "@/lib/suppliers/duffel";
import { duffelErrorLog, duffelErrorMessage, mapDuffelOffer, MAX_STORED_OFFERS, offerRequestFromSearch, offerView, priceCheck } from "@/lib/suppliers/duffel-map";
import { supplierOfferProblems } from "@/lib/flight-suppliers";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const TODAY = "2026-11-27";
const TEST_ENV = { DUFFEL_ACCESS_TOKEN: "duffel_test_SECRETVALUE123", DUFFEL_ENVIRONMENT: "test" };
const CONNECTED = [{ name: "Duffel" }];

const search = (over = {}) => ({
  origin: "JFK", destination: "EWR", depart_on: "2027-01-15", return_on: null, adults: 1, children: 0, infants: 0, cabin: "Economy", request: {}, ...over,
});

/** TEST-ONLY sample, shaped like Duffel's documented offer. */
const sampleOffer = (over = {}) => ({
  id: "off_0000TEST1",
  live_mode: false,
  total_amount: "120.50",
  total_currency: "USD",
  base_amount: "100.00",
  base_currency: "USD",
  tax_amount: "20.50",
  tax_currency: "USD",
  expires_at: "2026-11-27T21:00:00Z",
  owner: { iata_code: "ZZ", name: "Duffel Airways" },
  passengers: [{ id: "pas_A", type: "adult" }],
  payment_requirements: { requires_instant_payment: false },
  conditions: { refund_before_departure: { allowed: false }, change_before_departure: { allowed: true, penalty_amount: "25.00", penalty_currency: "USD" } },
  available_services: [{ id: "ase_1" }],
  slices: [
    {
      origin: { iata_code: "JFK" },
      destination: { iata_code: "EWR" },
      duration: "PT2H10M",
      fare_brand_name: "Basic",
      conditions: {},
      segments: [
        {
          marketing_carrier: { iata_code: "ZZ", name: "Duffel Airways" },
          operating_carrier: { iata_code: "ZZ", name: "Duffel Airways" },
          marketing_carrier_flight_number: "1234",
          origin: { iata_code: "JFK", name: "John F. Kennedy International Airport" },
          destination: { iata_code: "EWR", name: "Newark Liberty International Airport" },
          origin_terminal: "4",
          departing_at: "2027-01-15T10:30:00",
          arriving_at: "2027-01-15T12:40:00",
          duration: "PT2H10M",
          aircraft: { name: "Airbus A320" },
          stops: [],
          passengers: [{ passenger_id: "pas_A", cabin_class_marketing_name: "Economy", baggages: [{ type: "checked", quantity: 1 }, { type: "carry_on", quantity: 1 }] }],
        },
      ],
    },
  ],
  ...over,
});

/** A fake fetch that records calls and answers like Duffel. */
function fakeFetch(status, body, headers = { "x-request-id": "req_TEST" }) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
  };
  return { fn, calls };
}

describe("configuration: test mode only, token stays on the server", () => {
  it("connects only with DUFFEL_ENVIRONMENT=test and a Duffel test token, and never says the token", () => {
    assert.deepEqual(duffelStatus(TEST_ENV), { ok: true });
    for (const env of [{}, { DUFFEL_ACCESS_TOKEN: "duffel_test_x" }, { ...TEST_ENV, DUFFEL_ENVIRONMENT: "live" }, { ...TEST_ENV, DUFFEL_ACCESS_TOKEN: "duffel_live_x" }, { ...TEST_ENV, DUFFEL_ACCESS_TOKEN: "abc" }]) {
      const s = duffelStatus(env);
      assert.equal(s.ok, false, JSON.stringify(env));
      assert.ok(!JSON.stringify(s).includes("duffel_test_x") && !JSON.stringify(s).includes("duffel_live_x"));
    }
  });

  it("the token is read from the server environment only: never NEXT_PUBLIC_, never in browser code or the repository", () => {
    const files = [];
    const walk = (d) => readdirSync(d).forEach((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : /\.(ts|tsx|mjs|js|json|md|sql)$/.test(n) && files.push(join(d, n))));
    for (const dir of ["src", "scripts", "supabase", "docs", "tests"]) walk(fileURLToPath(new URL(`../../${dir}`, import.meta.url)));
    for (const f of files.filter((x) => !x.endsWith("duffel.test.mjs"))) {
      const src = readFileSync(f, "utf8");
      assert.ok(!/NEXT_PUBLIC_DUFFEL/.test(src), `${f}: no public Duffel variable`);
      assert.ok(!/duffel_(test|live)_[A-Za-z0-9_-]{20,}/.test(src), `${f}: no Duffel token committed`);
      if (/^"use client"/.test(src)) assert.ok(!/DUFFEL_ACCESS_TOKEN|suppliers\/duffel["']|duffel-store/.test(src), `${f}: browser code never touches the connection`);
    }
    assert.match(read("src/lib/suppliers/duffel.ts"), /if \(typeof window !== "undefined"\) throw new Error\("The Duffel connection can only be used on the server\."\);/);
  });
});

describe("the request to Duffel", () => {
  it("calls api.duffel.com with the bearer token, Duffel-Version v2 and JSON, and returns Duffel's data", async () => {
    const f = fakeFetch(201, { data: { id: "orq_TEST", live_mode: false, offers: [] } });
    const data = await createOfferRequest({ data: { slices: [], passengers: [], cabin_class: "economy" } }, { fetchImpl: f.fn, env: TEST_ENV });
    assert.equal(data.id, "orq_TEST");
    const [{ url, init }] = f.calls;
    assert.equal(url, "https://api.duffel.com/air/offer_requests?return_offers=true&supplier_timeout=20000");
    assert.equal(init.method, "POST");
    assert.equal(init.headers.Authorization, "Bearer duffel_test_SECRETVALUE123");
    assert.equal(init.headers["Duffel-Version"], "v2");
    assert.equal(init.headers["Content-Type"], "application/json");
  });

  it("refuses anything Duffel marks as live, whatever the token", async () => {
    const f = fakeFetch(200, { data: { id: "off_X", live_mode: true } });
    await assert.rejects(getOffer("off_X", { fetchImpl: f.fn, env: TEST_ENV }), (e) => e.info.code === "live_mode_refused");
    const g = fakeFetch(200, { data: { id: "off_X" } });
    await assert.rejects(getOffer("off_X", { fetchImpl: g.fn, env: TEST_ENV }), (e) => e.info.code === "live_mode_refused", "no live_mode flag is not test mode");
  });

  it("doesn't call Duffel at all without test-mode configuration", async () => {
    const f = fakeFetch(200, { data: { live_mode: false } });
    await assert.rejects(duffelRequest("GET", "/air/offers/off_X", undefined, { fetchImpl: f.fn, env: { ...TEST_ENV, DUFFEL_ENVIRONMENT: "live" } }), (e) => e.info.code === "not_configured");
    assert.equal(f.calls.length, 0);
  });

  it("turns Duffel's errors into plain messages and a log line without the token", async () => {
    const f = fakeFetch(422, { errors: [{ code: "validation_error", title: "Invalid", message: "departure_date must be after today" }], meta: {} });
    const err = await createOfferRequest({ data: { slices: [], passengers: [], cabin_class: "economy" } }, { fetchImpl: f.fn, env: TEST_ENV }).catch((e) => e);
    assert.deepEqual(err.info, { status: 422, code: "validation_error", title: "Invalid", message: "departure_date must be after today", requestId: "req_TEST" });
    assert.equal(duffelErrorMessage(err.info), "Duffel couldn't do this: departure_date must be after today");
    assert.equal(duffelErrorMessage({ status: 401 }), "Duffel refused the connection: ask your admin to check the Duffel test token.");
    assert.equal(duffelErrorMessage({}), "Duffel didn't respond. Try again in a moment.");
    assert.equal(duffelErrorMessage({ status: 429 }), "Too many Duffel requests right now. Try again in a minute.");
    assert.equal(duffelErrorMessage({ status: 400, code: "offer_no_longer_available" }), "This offer is no longer available. Search again.");
    const log = duffelErrorLog({ status: 401, message: "bad token duffel_test_SECRETVALUE123" });
    assert.ok(!log.includes("SECRETVALUE"));
    assert.match(log, /^status=401 code=none request_id=none message="bad token \[redacted\]"$/);
  });

  it("a timeout or lost connection is reported as 'didn't respond'", async () => {
    const err = await duffelRequest("GET", "/air/offers/off_X", undefined, { fetchImpl: async () => { throw new Error("timeout"); }, env: TEST_ENV }).catch((e) => e);
    assert.deepEqual(err.info, {});
  });

  it("only calls the paths it expects", async () => {
    await assert.rejects(duffelRequest("GET", "/../payments", undefined, { fetchImpl: fakeFetch(200, {}).fn, env: TEST_ENV }), /Unexpected Duffel path/);
    assert.throws(() => getOffer("../orders"), /Unexpected Duffel offer ID/);
  });
});

describe("saved search → Duffel offer request", () => {
  it("one-way, return and multi-city become one, two and several slices", () => {
    assert.deepEqual(offerRequestFromSearch(search(), { children: [], infants: [] }, TODAY).body.data.slices, [{ origin: "JFK", destination: "EWR", departure_date: "2027-01-15" }]);
    assert.deepEqual(offerRequestFromSearch(search({ return_on: "2027-01-22" }), { children: [], infants: [] }, TODAY).body.data.slices.map((s) => `${s.origin}-${s.destination} ${s.departure_date}`), ["JFK-EWR 2027-01-15", "EWR-JFK 2027-01-22"]);
    const multi = offerRequestFromSearch(search({ request: { further_legs: [{ origin: "EWR", destination: "LHR", depart_on: "2027-01-20" }, { origin: "LHR", destination: "DXB", depart_on: "2027-01-27" }] } }), { children: [], infants: [] }, TODAY);
    assert.equal(multi.body.data.slices.length, 3);
  });

  it("sends adults by type and children and infants by age, as Duffel requires", () => {
    const r = offerRequestFromSearch(search({ adults: 2, children: 1, infants: 1 }), { children: [7], infants: [1] }, TODAY);
    assert.deepEqual(r.body.data.passengers, [{ type: "adult" }, { type: "adult" }, { age: 7 }, { age: 1 }]);
    assert.equal(offerRequestFromSearch(search({ children: 1 }), { children: [], infants: [] }, TODAY).problem, "Enter the age of each child (1).");
    assert.equal(offerRequestFromSearch(search({ children: 1 }), { children: [14], infants: [] }, TODAY).problem, "A child is 2 to 11 years old.");
    assert.equal(offerRequestFromSearch(search({ infants: 1 }), { children: [], infants: [2] }, TODAY).problem, "An infant is under 2 (age 0 or 1).");
  });

  it("maps cabin and stops; lists what Duffel's search doesn't take", () => {
    const r = offerRequestFromSearch(search({ cabin: "Premium economy", request: { stops: "Direct only", via: ["DOH"], time_preferences: { outbound: "Evening" }, baggage_requested: { need: "Checked bags" } } }), { children: [], infants: [] }, TODAY);
    assert.equal(r.body.data.cabin_class, "premium_economy");
    assert.equal(r.body.data.max_connections, 0);
    assert.deepEqual(r.notSent, ["Connection airports", "Time of day", "Baggage needs (check each offer's baggage)"]);
    assert.equal(offerRequestFromSearch(search(), { children: [], infants: [] }, TODAY).body.data.max_connections, undefined, "not stated: Duffel's default");
  });

  it("refuses past dates and broken searches instead of guessing", () => {
    assert.match(offerRequestFromSearch(search({ depart_on: "2026-01-01" }), { children: [], infants: [] }, TODAY).problem, /has passed/);
    assert.match(offerRequestFromSearch(search({ request: { further_legs: [{ origin: "EWR", destination: "LHR", depart_on: "2027-01-01" }] } }), { children: [], infants: [] }, TODAY).problem, /incomplete/);
    assert.match(offerRequestFromSearch(search({ return_on: "2027-01-22", request: { further_legs: [{ origin: "EWR", destination: "LHR", depart_on: "2027-01-20" }] } }), { children: [], infants: [] }, TODAY).problem, /both a return and a multi-city/);
  });
});

describe("Duffel offer → stored and shown, exactly as Duffel returned it", () => {
  const FETCHED = "2026-11-27T20:30:00.000Z";

  it("keeps Duffel's total, currency, split, airline, flights, baggage and conditions", () => {
    const m = mapDuffelOffer(sampleOffer(), FETCHED);
    assert.equal(m.total, 120.5);
    assert.deepEqual([m.row.base_amount, m.row.tax_amount, m.row.currency], [100, 20.5, "USD"]);
    assert.equal(m.row.provider, "Duffel");
    assert.equal(m.row.test_mode, true);
    assert.equal(m.row.validating_carrier, "ZZ");
    assert.equal(m.row.stops, 0);
    assert.equal(m.row.refundable, false);
    assert.equal(m.row.changeable, true);
    assert.equal(m.row.fare_brand, "Basic");
    assert.ok(!("available_services" in m.row.raw), "services are not kept");
    assert.deepEqual(supplierOfferProblems(m.offer, CONNECTED), [], "passes the CRM's offer checks");
  });

  it("an offer Duffel marks live, or one missing ID, total, currency or flights, is dropped, not repaired", () => {
    assert.equal(mapDuffelOffer(sampleOffer({ live_mode: true }), FETCHED), null);
    assert.equal(mapDuffelOffer(sampleOffer({ live_mode: undefined }), FETCHED), null);
    assert.equal(mapDuffelOffer(sampleOffer({ total_amount: null }), FETCHED), null);
    assert.equal(mapDuffelOffer(sampleOffer({ total_currency: "dollars" }), FETCHED), null);
    const noFlights = mapDuffelOffer(sampleOffer({ slices: [] }), FETCHED);
    assert.deepEqual(supplierOfferProblems(noFlights.offer, CONNECTED), ["Offer has no flights."], "and the store refuses it");
  });

  it("without a consistent fare / tax split, the whole total is the fare (the total shown is always Duffel's)", () => {
    const m = mapDuffelOffer(sampleOffer({ base_amount: null, tax_amount: null }), FETCHED);
    assert.deepEqual([m.row.base_amount, m.row.tax_amount, m.row.itinerary.price_breakdown], [120.5, 0, false]);
    const other = mapDuffelOffer(sampleOffer({ base_currency: "GBP" }), FETCHED);
    assert.equal(other.row.itinerary.price_breakdown, false);
  });

  it("the page shows the stored offer with TEST data, baggage and conditions as Duffel stated them", () => {
    const m = mapDuffelOffer(sampleOffer(), FETCHED);
    const v = offerView({ id: "row1", ...m.row, total_amount: "120.50", base_amount: "100.00", tax_amount: "20.50" });
    assert.equal(v.testMode, true);
    assert.equal(v.total, 120.5);
    assert.deepEqual(v.breakdown, { base: 100, tax: 20.5 });
    assert.equal(v.airline, "Duffel Airways · ZZ");
    assert.deepEqual(v.carriers, ["ZZ"]);
    assert.deepEqual(v.baggage, [{ slice: 0, lines: ["Passenger 1 (adult): 1 × checked, 1 × carry on"] }]);
    assert.deepEqual(v.conditions, [
      { label: "Refund before departure", value: "Not allowed" },
      { label: "Change before departure", value: "Allowed, penalty USD 25.00" },
    ]);
    const unknown = offerView({ id: "row2", ...mapDuffelOffer(sampleOffer({ conditions: {}, slices: [{ ...sampleOffer().slices[0], segments: [{ ...sampleOffer().slices[0].segments[0], passengers: [] }] }] }), FETCHED).row, total_amount: "120.50" });
    assert.deepEqual(unknown.conditions.map((c) => c.value), ["Not stated by Duffel", "Not stated by Duffel"]);
    assert.deepEqual(unknown.baggage[0].lines, ["Not stated by Duffel"]);
  });

  it("keeps at most the 50 cheapest offers", () => {
    assert.equal(MAX_STORED_OFFERS, 50);
    assert.match(read("src/lib/suppliers/duffel-store.ts"), /\.sort\(\(a, b\) => a\.total - b\.total\)\.slice\(0, MAX_STORED_OFFERS\)/);
  });
});

describe("the search action: permissions, limits and order of work", () => {
  const a = read("src/lib/actions/duffel-search.ts");

  it("is for the roles that may create flight searches, and needs test mode configured", () => {
    assert.match(a, /const ALLOWED: AppRole\[\] = \["admin", "sales_manager", "sales_agent", "ticketing_agent"\];/);
    assert.match(a, /if \(!status\.ok\) return \{ message: "Duffel test mode isn't configured\. Ask your admin\." \} as const;/);
  });

  it("reads the search as the user, logs it through the database (access + daily limit) BEFORE asking Duffel, then stores", () => {
    const fn = a.slice(a.indexOf("export async function searchDuffelOffers"), a.indexOf("export async function listDuffelOffers"));
    const order = ['.from("flight_searches")', "offerRequestFromSearch(", 'rpc("claim_supplier_search"', "createOfferRequest(", "storeDuffelOffers(", 'finishSupplierSearch(claimed, { status: "Completed"'];
    let at = -1;
    for (const s of order) { const n = fn.indexOf(s, at + 1); assert.ok(n > at, s); at = n; }
    assert.match(fn, /console\.error\("Duffel search failed:", duffelErrorLog\(info\)\);/);
    assert.ok(!/console\.\w+\([^)]*(process\.env|token|headers)/i.test(a), "nothing key-bearing is logged");
  });

  it("lists offers as the signed-in user, from the latest search only", () => {
    const fn = a.slice(a.indexOf("export async function listDuffelOffers"));
    assert.match(fn, /const supabase = await createClient\(\);/);
    assert.ok(!/createAdminClient/.test(fn));
    assert.match(fn, /\.eq\("supplier_request_id", last\.id\)/);
  });

  it("the offer list says TEST everywhere and books nothing", () => {
    const ui = read("src/components/flights/DuffelOffers.tsx");
    assert.match(ui, /sandbox data, not real fares or availability\. Nothing is booked here\./);
    assert.match(ui, />TEST</);
    assert.match(ui, /Not a real fare or availability\./);
    assert.ok(!/createOrder|air\/orders|book\(/i.test(ui), "no booking in Phase A");
  });

  it("the supplier card says test mode when Duffel is connected; manual workflow stays", () => {
    const card = read("src/components/flights/FlightSupplierStatus.tsx");
    assert.match(card, /TEST MODE/);
    assert.match(card, /Use the manual workflow on each booking for real reservations\./);
    assert.match(card, /Record a reservation \(PNR\), check it with the airline or consolidator/);
  });
});

describe("Phase B: offer details and price check", () => {
  const FETCHED = "2026-11-27T20:30:00.000Z";
  const CHECKED = "2026-11-27T20:40:00.000Z";
  const stored = (over = {}) => {
    const m = mapDuffelOffer(sampleOffer(), FETCHED);
    return { id: "row1", ...m.row, total_amount: "120.50", ...over };
  };

  it("shows payment requirements and whether ID documents are needed, as Duffel stated them", () => {
    const v = offerView(stored());
    assert.deepEqual(v.payment, { requiresInstantPayment: false, priceGuaranteeExpiresAt: null, paymentRequiredBy: null });
    assert.equal(v.identityDocumentsRequired, false);
    assert.deepEqual(v.priceChecks, []);
    const unstated = offerView({ ...stored(), itinerary: { ...stored().itinerary, payment_requirements: {} } });
    assert.equal(unstated.payment.requiresInstantPayment, null);
  });

  it("same price: the offer is refreshed and the check is remembered", () => {
    const { outcome, row } = priceCheck(stored(), mapDuffelOffer(sampleOffer(), CHECKED), CHECKED);
    assert.deepEqual(outcome, { kind: "same", total: 120.5, currency: "USD" });
    assert.deepEqual(row.itinerary.price_checks, [{ at: CHECKED, total: 120.5, currency: "USD" }]);
    assert.equal(row.fetched_at, CHECKED);
  });

  it("changed price: both prices are reported, never smoothed over", () => {
    const fresh = mapDuffelOffer(sampleOffer({ total_amount: "135.00", base_amount: "110.00", tax_amount: "25.00" }), CHECKED);
    const { outcome, row } = priceCheck(stored(), fresh, CHECKED);
    assert.deepEqual(outcome, { kind: "changed", before: { total: 120.5, currency: "USD" }, now: { total: 135, currency: "USD" } });
    assert.equal(row.base_amount + row.tax_amount, 135);
  });

  it("an incomplete answer, or a different offer, is never accepted as this offer", () => {
    assert.equal(priceCheck(stored(), null, CHECKED).outcome.kind, "gone");
    assert.equal(priceCheck(stored(), null, CHECKED).row, null);
    const other = mapDuffelOffer(sampleOffer({ id: "off_OTHER" }), CHECKED);
    assert.deepEqual(priceCheck(stored(), other, CHECKED).outcome, { kind: "gone", message: "Duffel returned a different offer. Search again." });
  });

  it("keeps at most the last 10 checks", () => {
    let s = stored();
    for (let i = 0; i < 12; i++) {
      const at = `2026-11-27T21:${String(i).padStart(2, "0")}:00.000Z`;
      const r = priceCheck(s, mapDuffelOffer(sampleOffer(), at), at);
      s = { ...s, ...r.row };
    }
    assert.equal(s.itinerary.price_checks.length, 10);
    assert.equal(s.itinerary.price_checks.at(-1).at, "2026-11-27T21:11:00.000Z");
  });

  it("the action reads the offer as the user (Duffel, test mode only), asks Duffel, checks, then refreshes", () => {
    const a = read("src/lib/actions/duffel-search.ts");
    const fn = a.slice(a.indexOf("export async function checkDuffelOffer"));
    const order = ['.from("flight_offers")', '.eq("test_mode", true)', "getOffer(stored.provider_offer_id)", "supplierOfferProblems(mapped.offer)", "priceCheck(stored, usable, checkedAt)", "refreshDuffelOffer(stored.id, row)"];
    let at = -1;
    for (const s of order) { const n = fn.indexOf(s, at + 1); assert.ok(n > at, s); at = n; }
    assert.match(fn, /const ctx = await context\(\);/, "same roles and test-mode check as search");
    assert.match(fn, /console\.error\("Duffel price check failed:", duffelErrorLog\(info\)\);/);
    assert.match(fn, /Duffel says this offer is no longer available\. Search again\./);
  });

  it("the refresh writes only test-mode Duffel offers, through the supplier connection", () => {
    const store = read("src/lib/suppliers/duffel-store.ts");
    const fn = store.slice(store.indexOf("export async function refreshDuffelOffer"));
    assert.match(fn, /if \(!admin \|\| !row\.test_mode\) return false;/);
    assert.match(fn, /\.update\(changes\)\.eq\("id", rowId\)\.eq\("provider", "Duffel"\)\.eq\("test_mode", true\)/);
    assert.match(fn, /const \{ provider: _p, provider_offer_id: _id, test_mode: _t, \.\.\.changes \} = row;/, "provider, offer ID and test flag never change");
  });

  it("the panel reports unchanged, changed and unavailable clearly, with Duffel's caveat", () => {
    const ui = read("src/components/flights/DuffelOffers.tsx");
    assert.match(ui, /Still available at \{money\(outcome\.total, outcome\.currency\)\}: unchanged/);
    assert.match(ui, /Price changed: was \{money\(outcome\.before\.total, outcome\.before\.currency\)\}, now \{money\(outcome\.now\.total, outcome\.now\.currency\)\}/);
    assert.match(ui, /a successful check doesn&apos;t guarantee the offer when booking, so booking always checks again\./);
    assert.ok(!/createOrder|air\/orders/i.test(ui), "still no booking in Phase B");
  });
});

describe("startup diagnostic: why Duffel is or isn't connected, never a value", () => {
  const T = "duffel_test_FAKEVALUE0123456789";
  const line = (env) => duffelDiagnostic(env);

  it("reports the status code and the shape of each setting", () => {
    assert.equal(line({ DUFFEL_ACCESS_TOKEN: T, DUFFEL_ENVIRONMENT: "test" }), `duffel-config status=configured token=present token_len=${T.length} token_kind=duffel_test token_outer_space=n env=present env_len=4 env_kind=exact_test names=DUFFEL_ACCESS_TOKEN,DUFFEL_ENVIRONMENT`);
    assert.equal(line({}), "duffel-config status=no_token token=absent env=absent names=none");
  });

  it("names each common mistake", () => {
    assert.match(line({ DUFFEL_ACCESS_TOKEN: T, DUFFEL_ENVIRONMENT: "test\n" }), /status=env_not_test .* env_len=5 env_kind=test_with_space_or_newline/);
    assert.match(line({ DUFFEL_ACCESS_TOKEN: T, DUFFEL_ENVIRONMENT: "Test" }), /env_kind=test_wrong_case/);
    assert.match(line({ DUFFEL_ACCESS_TOKEN: T, DUFFEL_ENVIRONMENT: '"test"' }), /env_kind=quoted_test/);
    assert.match(line({ DUFFEL_ACCESS_TOKEN: T, DUFFEL_ENVIRONMENT: "DUFFEL_ENVIRONMENT=test" }), /env_kind=includes_name/);
    assert.match(line({ DUFFEL_ACCESS_TOKEN: `DUFFEL_ACCESS_TOKEN=${T}`, DUFFEL_ENVIRONMENT: "test" }), /status=not_test_token .* token_kind=includes_name/);
    assert.match(line({ DUFFEL_ACCESS_TOKEN: `"${T}"`, DUFFEL_ENVIRONMENT: "test" }), /token_kind=quoted/);
    assert.match(line({ DUFFEL_ACCESS_TOKEN: "duffel_live_X", DUFFEL_ENVIRONMENT: "test" }), /status=not_test_token .* token_kind=duffel_live/);
    assert.match(line({ DUFFEL_ACCESS_TOKEN: ` ${T} `, DUFFEL_ENVIRONMENT: "test" }), /status=configured .* token_outer_space=y/);
    assert.match(line({ DUFFEL_ACCES_TOKEN: T, DUFFEL_ENVIRONMENT: "test" }), /status=no_token token=absent .* names=DUFFEL_ACCES_TOKEN,DUFFEL_ENVIRONMENT/, "a misspelt name shows up by name");
  });

  it("never contains the token or the environment value, whatever was pasted where", () => {
    for (const env of [
      { DUFFEL_ACCESS_TOKEN: T, DUFFEL_ENVIRONMENT: "test" },
      { DUFFEL_ACCESS_TOKEN: `DUFFEL_ACCESS_TOKEN=${T}`, DUFFEL_ENVIRONMENT: T },
      { DUFFEL_ACCESS_TOKEN: "secret-not-a-token-ABCDEFGH", DUFFEL_ENVIRONMENT: "production-SECRETISH" },
    ]) {
      const l = line(env);
      for (const v of [T, "FAKEVALUE", "secret-not-a-token", "ABCDEFGH", "SECRETISH"]) assert.ok(!l.includes(v), `${v} leaked`);
    }
  });

  it("is logged once when the server starts, and nothing else about Duffel is logged there", () => {
    const src = read("src/instrumentation.ts");
    assert.match(src, /const \{ duffelDiagnostic \} = await import\("@\/lib\/suppliers\/duffel"\);\n  console\.info\(duffelDiagnostic\(\)\);/);
    assert.ok(!/DUFFEL_ACCESS_TOKEN|process\.env\.DUFFEL/.test(src), "instrumentation never reads the values itself");
  });
});
