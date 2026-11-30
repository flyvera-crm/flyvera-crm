// SAMPLE itinerary PDF for Duffel TEST orders. The order below is a TEST-ONLY sample shaped like the stored
// supplier_test_orders.raw (passenger details already removed); it exists only in this test file.
// Run with: npm run test:unit
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { itineraryEligible, NOT_PROVIDED, readableDuration, SAMPLE_BANNER, SAMPLE_NOTICE, sampleItinerary } from "@/lib/sample-itinerary";
import { pdfSafe, sampleItineraryPdf } from "@/lib/sample-itinerary-pdf";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const segment = (over = {}) => ({
  marketing_carrier: { iata_code: "ZZ", name: "Duffel Airways" },
  operating_carrier: { iata_code: "ZZ", name: "Duffel Airways" },
  marketing_carrier_flight_number: "8925",
  origin: { iata_code: "JFK", name: "John F. Kennedy International Airport", city_name: "New York" },
  destination: { iata_code: "EWR", name: "Newark Liberty International Airport", city_name: "Newark" },
  origin_terminal: "2",
  destination_terminal: "1",
  departing_at: "2027-01-15T10:50:00",
  arriving_at: "2027-01-15T11:27:00",
  duration: "PT37M",
  aircraft: { name: "Boeing 777-300" },
  passengers: [{ passenger_id: "pas_A", cabin_class_marketing_name: "Economy", baggages: [{ type: "checked", quantity: 1 }, { type: "carry_on", quantity: 1 }] }],
  ...over,
});
const order = (rawOver = {}, over = {}) => ({
  id: "t1",
  provider: "Duffel",
  provider_order_id: "ord_0000TESTSAMPLE",
  order_type: "hold",
  status: "Held",
  total_amount: "31.18",
  currency: "USD",
  test_mode: true,
  created_at: "2026-11-30T19:40:00Z",
  raw: {
    id: "ord_0000TESTSAMPLE",
    live_mode: false,
    booking_reference: "RZPNX8",
    documents: [{ type: "electronic_ticket", unique_identifier: "1234567890123" }],
    owner: { iata_code: "ZZ", name: "Duffel Airways" },
    total_amount: "31.18",
    total_currency: "USD",
    base_amount: "26.42",
    base_currency: "USD",
    tax_amount: "4.76",
    tax_currency: "USD",
    tax_breakdown: [{ code: "GB", description: "UK Air Passenger Duty, an excise duty charged on each passenger", amount: "2.38", currency: "USD" }],
    conditions: { refund_before_departure: { allowed: true, penalty_amount: "10.00", penalty_currency: "USD" }, change_before_departure: { allowed: false } },
    passengers: [{ id: "pas_A", type: "adult" }],
    slices: [{ origin: { iata_code: "JFK" }, destination: { iata_code: "EWR" }, duration: "PT37M", fare_brand_name: "Basic", segments: [segment()] }],
    ...rawOver,
  },
  ...over,
});

describe("what the sample itinerary contains: only stored details", () => {
  it("takes flights, times, airports, cabin, baggage, fare and conditions from the stored order", () => {
    const it_ = sampleItinerary(order());
    assert.equal(it_.testOrderReference, "ord_0000TESTSAMPLE");
    assert.equal(it_.airline, "Duffel Airways · ZZ");
    assert.deepEqual(it_.passengers, ["Adult"]);
    const g = it_.slices[0].segments[0];
    assert.deepEqual(
      [g.carrierCode, g.flightNumber, g.from.code, g.from.terminal, g.to.code, g.departDate, g.departTime, g.arriveTime, g.duration, g.cabin, g.aircraft],
      ["ZZ", "8925", "JFK", "2", "EWR", "2027-01-15", "10:50", "11:27", "37m", "Economy", "Boeing 777-300"],
    );
    assert.deepEqual(g.baggage, ["Adult: 1 checked bag, 1 carry-on bag"]);
    assert.equal(g.operatingCarrier, null, "same as the marketing carrier");
    assert.deepEqual(it_.fare, { total: 31.18, currency: "USD", base: 26.42, tax: 4.76, taxLines: [{ label: "GB · UK Air Passenger Duty", amount: 2.38 }] });
    assert.deepEqual(it_.conditions, [
      { label: "Refund before departure", value: "Allowed, penalty USD 10.00" },
      { label: "Change before departure", value: "Not allowed" },
    ]);
  });

  it("never invents: missing details stay empty or say 'Not provided by the supplier'", () => {
    const bare = sampleItinerary(order({
      owner: {}, base_amount: null, tax_amount: null, conditions: {}, passengers: [],
      slices: [{ segments: [segment({ marketing_carrier_flight_number: undefined, aircraft: undefined, origin_terminal: undefined, duration: undefined, departing_at: undefined, passengers: [] })] }],
    }));
    const g = bare.slices[0].segments[0];
    assert.equal(bare.airline, null);
    assert.equal(g.flightNumber, null);
    assert.equal(g.aircraft, null);
    assert.equal(g.from.terminal, null);
    assert.equal(g.duration, null);
    assert.deepEqual([g.departDate, g.departTime], [null, null]);
    assert.deepEqual(g.baggage, []);
    assert.equal(g.cabin, null);
    assert.deepEqual([bare.fare.base, bare.fare.tax], [null, null], "no split without both amounts");
    assert.equal(bare.fare.total, 31.18);
    assert.deepEqual(bare.conditions.map((c) => c.value), [NOT_PROVIDED, NOT_PROVIDED]);
    assert.deepEqual(bare.passengers, []);
  });

  it("never shows passenger names, the test booking reference or test document numbers", () => {
    const it_ = sampleItinerary(order({ passengers: [{ id: "pas_A", type: "adult", given_name: "Testa", family_name: "Fictionalia" }] }));
    const json = JSON.stringify(it_);
    for (const s of ["Testa", "Fictionalia", "RZPNX8", "1234567890123"]) assert.ok(!json.includes(s), s);
  });

  it("is only for Duffel TEST orders with flights", () => {
    assert.equal(itineraryEligible(order()), true);
    assert.equal(itineraryEligible(order({}, { test_mode: false })), false);
    assert.equal(itineraryEligible(order({}, { provider: "Amadeus" })), false);
    assert.equal(itineraryEligible(order({ slices: [] })), false);
    assert.throws(() => sampleItinerary(order({ slices: [] })), /no flights/);
  });

  it("labels return and multi-city flights, and reads durations", () => {
    const back = { origin: { iata_code: "EWR" }, destination: { iata_code: "JFK" }, segments: [segment({ origin: { iata_code: "EWR" }, destination: { iata_code: "JFK" } })] };
    assert.deepEqual(sampleItinerary(order({ slices: [order().raw.slices[0], back] })).slices.map((s) => s.label), ["Outbound", "Return"]);
    assert.deepEqual(sampleItinerary(order({ slices: [order().raw.slices[0], back, back] })).slices.map((s) => s.label), ["Flight 1", "Flight 2", "Flight 3"]);
    assert.equal(readableDuration("PT7H20M"), "7h 20m");
    assert.equal(readableDuration("P1DT2H"), "1d 2h");
    assert.equal(readableDuration("soon"), null);
  });
});

describe("the PDF: A4, branded, unmistakably a SAMPLE", () => {
  it("is a valid A4 PDF with SAMPLE metadata", async () => {
    const { bytes } = await sampleItineraryPdf(sampleItinerary(order()), "2026-11-30");
    assert.equal(Buffer.from(bytes.slice(0, 5)).toString(), "%PDF-");
    const doc = await PDFDocument.load(bytes);
    assert.equal(doc.getPageCount(), 1);
    const { width, height } = doc.getPage(0).getSize();
    assert.deepEqual([Math.round(width), Math.round(height)], [595, 842]);
    assert.match(doc.getTitle(), /SAMPLE . NOT VALID FOR TRAVEL/);
    assert.match(doc.getSubject(), /No airline ticket has been issued/);
  });

  it("shows the banner and notice, the TEST ORDER REFERENCE label and the stored details", async () => {
    const { lines } = await sampleItineraryPdf(sampleItinerary(order()), "2026-11-30");
    const all = lines.join("\n");
    assert.ok(lines.filter((l) => l.includes(pdfSafe(SAMPLE_BANNER))).length >= 3, "banner, watermark and footer");
    assert.ok(all.includes(SAMPLE_NOTICE));
    assert.ok(lines.includes("TEST ORDER REFERENCE"));
    assert.ok(lines.includes("ord_0000TESTSAMPLE"));
    for (const s of ["SAMPLE FLIGHT ITINERARY", "ZZ 8925", "10:50", "11:27", "JFK", "EWR", "Duration 37m", "Cabin: Economy", "USD 31.18", "USD 26.42", "USD 4.76", "Adult: 1 checked bag, 1 carry-on bag"]) {
      assert.ok(all.includes(s), s);
    }
  });

  it("never prints a PNR, booking reference, ticket number or passenger name; 'PNR' appears only in the disclaimers", async () => {
    const { lines } = await sampleItineraryPdf(sampleItinerary(order({ passengers: [{ id: "pas_A", type: "adult", given_name: "Testa" }] })), "2026-11-30");
    const all = lines.join("\n");
    for (const s of ["RZPNX8", "1234567890123", "Testa", "E-TICKET", "Ticket number", "BOOKING REFERENCE"]) assert.ok(!all.includes(s), s);
    for (const l of lines.filter((x) => /PNR/.test(x))) assert.match(l, /not a PNR|Not a ticket, booking confirmation, PNR/, l);
    assert.ok(all.includes("Passenger names are not kept in the CRM"));
  });

  it("missing details print as 'Not provided by the supplier', never as guesses", async () => {
    const bare = order({ owner: {}, base_amount: null, slices: [{ segments: [segment({ departing_at: undefined, passengers: [] })] }] });
    const { lines } = await sampleItineraryPdf(sampleItinerary(bare), "2026-11-30");
    const all = lines.join("\n");
    assert.ok(all.includes(NOT_PROVIDED));
    assert.ok(all.includes("--:--"), "no departure time is made up");
    assert.ok(all.includes("Fare and tax breakdown"));
  });

  it("long itineraries flow onto more pages, each with the banner, watermark and footer", async () => {
    const many = Array.from({ length: 6 }, () => ({ segments: [segment()] }));
    const { bytes, lines } = await sampleItineraryPdf(sampleItinerary(order({ slices: many })), "2026-11-30");
    const pages = (await PDFDocument.load(bytes)).getPageCount();
    assert.ok(pages >= 2);
    assert.equal(lines.filter((l) => l === "SAMPLE FLIGHT ITINERARY").length, pages, "header on every page");
    assert.equal(lines.filter((l) => l.startsWith(`${pdfSafe(SAMPLE_BANNER)}  `)).length, pages, "footer on every page");
  });

  it("keeps text within the standard PDF fonts", () => {
    assert.equal(pdfSafe("JFK → EWR · São Paulo — 日本"), "JFK > EWR · São Paulo — ??");
  });
});

describe("the download: who, what is read, and isolation from real bookings", () => {
  const route = read("src/app/(crm)/flights/test-orders/[id]/itinerary/route.ts");

  it("only admins and ticketing agents, checked before anything is read", () => {
    assert.match(route, /if \(!m \|\| !TEST_ORDER_ROLES\.includes\(m\.role\)\) return plain\(403,/);
    assert.ok(route.indexOf("TEST_ORDER_ROLES.includes") < route.indexOf('.from("supplier_test_orders")'));
    assert.match(read("src/lib/data/duffel-test-orders.ts"), /export const TEST_ORDER_ROLES: AppRole\[\] = \["admin", "ticketing_agent"\];/);
  });

  it("reads only TEST Duffel orders and their offer, as the signed-in user, and writes nothing", () => {
    assert.match(route, /const supabase = await createClient\(\);/);
    assert.ok(!/createAdminClient|service_role/i.test(route));
    assert.match(route, /\.eq\("test_mode", true\)\s*\.eq\("provider", "Duffel"\)/);
    assert.ok(!/\.(insert|update|upsert|delete|rpc)\(/.test(route), "read-only");
    const tables = [...route.matchAll(/from\("([a-z_]+)"\)/g)].map((m) => m[1]);
    assert.deepEqual([...new Set(tables)].sort(), ["flight_offers", "supplier_test_orders"]);
  });

  it("never touches bookings, tickets, PNR records, payments or invoices", () => {
    for (const f of ["src/app/(crm)/flights/test-orders/[id]/itinerary/route.ts", "src/lib/sample-itinerary.ts", "src/lib/sample-itinerary-pdf.ts"]) {
      const src = read(f);
      assert.ok(!/from\(\s*["'](bookings|tickets|pnr_records|payments|invoices|passengers|booking_segments)["']/.test(src), f);
      assert.ok(!/issue_ticket|invoicePdf|@\/lib\/data\/(bookings|invoices|ticketing)/.test(src), f);
    }
  });

  it("downloads as a clearly named SAMPLE file, never cached or indexed", () => {
    assert.match(route, /filename="FLYVERA-SAMPLE-itinerary-NOT-VALID-FOR-TRAVEL-\$\{ref\}\.pdf"/);
    assert.match(route, /"Cache-Control": "private, no-store"/);
    assert.match(route, /"X-Robots-Tag": "noindex"/);
  });

  it("the button appears only on eligible test orders, in the admin / ticketing Test orders section", () => {
    const ui = read("src/components/flights/TestOrders.tsx");
    assert.match(ui, /\{o\.itineraryAvailable && \(/);
    assert.match(ui, /Generate Sample Itinerary PDF/);
    assert.match(ui, /href=\{`\/flights\/test-orders\/\$\{o\.id\}\/itinerary`\}/);
    assert.match(read("src/lib/suppliers/duffel-orders.ts"), /itineraryAvailable: row\.test_mode === true && flights\.length > 0,/);
  });
});
