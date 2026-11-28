// Duffel TEST orders (Phase C). No network: the order logic is tested directly and the action's order of
// work is checked in the source. All passenger data below is fictional and exists only in this test file.
// Run with: npm run test:unit
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ageOn, orderBody, sanitizeOrder, testOrderRecord, testOrderView, validateTestPassengers } from "@/lib/suppliers/duffel-orders";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const TRAVEL = { firstDeparture: "2027-01-15", lastDeparture: "2027-01-22", today: "2026-11-27" };
const OFFER_PAX = [
  { id: "pas_A", type: "adult", age: null },
  { id: "pas_C", type: null, age: 7 },
  { id: "pas_I", type: null, age: 1 },
];
const adult = { title: "ms", givenName: "Testa", familyName: "Fictionalia", bornOn: "1990-05-01", gender: "f" };
const child = { title: "miss", givenName: "Junior", familyName: "Fictionalia", bornOn: "2019-06-01", gender: "f" };
const infant = { title: "mr", givenName: "Baby", familyName: "Fictionalia", bornOn: "2025-10-01", gender: "m" };
const CONTACT = { email: "test.passenger@example.com", phone: "+12125550123" };

describe("fictional test passengers: validated, never real", () => {
  it("accepts complete fictional passengers and pairs each infant with an adult", () => {
    const r = validateTestPassengers({ passengers: [adult, child, infant], contact: CONTACT }, OFFER_PAX, TRAVEL);
    assert.equal(r.ok, true);
    assert.deepEqual(r.passengers.map((p) => [p.id, p.given_name, p.born_on, p.email, p.phone_number]), [
      ["pas_A", "Testa", "1990-05-01", "test.passenger@example.com", "+12125550123"],
      ["pas_C", "Junior", "2019-06-01", "test.passenger@example.com", "+12125550123"],
      ["pas_I", "Baby", "2025-10-01", "test.passenger@example.com", "+12125550123"],
    ]);
    assert.equal(r.passengers[0].infant_passenger_id, "pas_I");
  });

  it("contact details must be fictional: an example.com address and an international number", () => {
    const r = validateTestPassengers({ passengers: [adult, child, infant], contact: { email: "someone@gmail.com", phone: "0501234567" } }, OFFER_PAX, TRAVEL);
    assert.equal(r.ok, false);
    assert.match(r.errors.contact.email, /fictional address at example\.com/);
    assert.match(r.errors.contact.phone, /International format/);
    assert.equal(validateTestPassengers({ passengers: [adult, child, infant], contact: { ...CONTACT, email: "x@mail.example.org" } }, OFFER_PAX, TRAVEL).ok, true);
  });

  it("checks names, titles, gender and dates of birth against the ages searched", () => {
    const r = validateTestPassengers(
      { passengers: [{ ...adult, givenName: "", title: "king", gender: "x" }, { ...child, bornOn: "2015-01-01" }, { ...infant, bornOn: "2030-01-01" }], contact: CONTACT },
      OFFER_PAX,
      TRAVEL,
    );
    assert.equal(r.ok, false);
    assert.deepEqual(Object.keys(r.errors.passengers[0]).sort(), ["gender", "givenName", "title"]);
    assert.match(r.errors.passengers[1].bornOn, /searched as age 7/);
    assert.match(r.errors.passengers[2].bornOn, /in the past/);
    const young = validateTestPassengers({ passengers: [{ ...adult, bornOn: "2012-01-01" }, child, infant], contact: CONTACT }, OFFER_PAX, TRAVEL);
    assert.match(young.errors.passengers[0].bornOn, /18 or over/);
    assert.equal(validateTestPassengers({ passengers: [{ ...adult, givenName: "Zoë" }, child, infant], contact: CONTACT }, OFFER_PAX, TRAVEL).ok, false, "Latin letters only, as airlines need");
  });

  it("refuses the linked lead's or customer's name, and a wrong number of passengers", () => {
    const r = validateTestPassengers({ passengers: [{ ...adult, familyName: "Hartley" }, child, infant], contact: CONTACT }, OFFER_PAX, TRAVEL, ["Amelie Hartley"]);
    assert.match(r.errors.passengers[0].familyName, /matches the linked lead or customer/);
    assert.equal(validateTestPassengers({ passengers: [adult], contact: CONTACT }, OFFER_PAX, TRAVEL).errors.form, "Enter all 3 passengers of this offer.");
    const twoInfants = [{ id: "pas_A", type: "adult", age: null }, { id: "pas_I1", type: null, age: 0 }, { id: "pas_I2", type: null, age: 1 }];
    assert.equal(validateTestPassengers({ passengers: [adult, infant, { ...infant, bornOn: "2026-01-10" }], contact: CONTACT }, twoInfants, TRAVEL).errors.form, "Each infant needs its own adult.");
  });

  it("counts age in whole years", () => {
    assert.equal(ageOn("2019-06-01", "2027-01-15"), 7);
    assert.equal(ageOn("2019-01-15", "2027-01-15"), 8);
    assert.equal(ageOn("2019-01-16", "2027-01-15"), 7);
  });
});

describe("the order request: hold when allowed, instant from the test balance otherwise", () => {
  const pax = validateTestPassengers({ passengers: [adult], contact: CONTACT }, [OFFER_PAX[0]], TRAVEL).passengers;

  it("a hold order carries no payment", () => {
    const { type, body } = orderBody({ offerId: "off_1", passengers: pax, requiresInstantPayment: false, totalAmount: "31.23", currency: "USD" });
    assert.equal(type, "hold");
    assert.deepEqual(Object.keys(body.data).sort(), ["metadata", "passengers", "selected_offers", "type"]);
    assert.deepEqual(body.data.selected_offers, ["off_1"]);
  });

  it("an instant order pays Duffel's exact total from the test balance", () => {
    const { type, body } = orderBody({ offerId: "off_1", passengers: pax, requiresInstantPayment: true, totalAmount: "31.23", currency: "USD" });
    assert.equal(type, "instant");
    assert.deepEqual(body.data.payments, [{ type: "balance", amount: "31.23", currency: "USD" }]);
  });
});

describe("what is kept: TEST record, no passenger details", () => {
  /** Shaped like Duffel's documented order (TEST-ONLY sample, fictional passenger). */
  const order = (over = {}) => ({
    id: "ord_0000TEST1",
    live_mode: false,
    booking_reference: "RZPNX8",
    total_amount: "31.23",
    total_currency: "USD",
    payment_status: { awaiting_payment: true, payment_required_by: "2026-11-28T20:00:00Z" },
    available_actions: ["cancel", "update"],
    documents: [],
    owner: { iata_code: "ZZ", name: "Duffel Airways" },
    passengers: [{ id: "pas_A", type: "adult", given_name: "Testa", family_name: "Fictionalia", born_on: "1990-05-01", email: "test.passenger@example.com", phone_number: "+12125550123", title: "ms", gender: "f", identity_documents: [] }],
    slices: [{ origin: { iata_code: "JFK", name: "John F. Kennedy International Airport", city: { name: "New York" } }, destination: { iata_code: "EWR" }, segments: [{ marketing_carrier: { iata_code: "ZZ", name: "Duffel Airways" }, marketing_carrier_flight_number: "9070", origin: { iata_code: "JFK" }, destination: { iata_code: "EWR" }, departing_at: "2027-01-15T10:50:00", passengers: [{ passenger_id: "pas_A", baggages: [] }] }] }],
    ...over,
  });
  const CTX = { organizationId: "org", searchId: "s1", offerRowId: "o1", createdBy: "u1", type: "hold" };

  it("removes every passenger and contact detail, keeps airline and airport names", () => {
    const clean = sanitizeOrder(order());
    const json = JSON.stringify(clean);
    for (const pii of ["Testa", "Fictionalia", "1990-05-01", "example.com", "+12125550123", "given_name", "born_on", "identity_documents"]) assert.ok(!json.includes(pii), pii);
    assert.equal(clean.owner.name, "Duffel Airways");
    assert.equal(clean.slices[0].origin.name, "John F. Kennedy International Airport");
    assert.equal(clean.slices[0].origin.city.name, "New York");
    assert.deepEqual(clean.passengers, [{ id: "pas_A", type: "adult" }]);
  });

  it("records a held TEST order with Duffel's references and price exactly", () => {
    const r = testOrderRecord(order(), CTX);
    assert.deepEqual(
      [r.provider, r.provider_order_id, r.order_type, r.status, r.booking_reference, r.total_amount, r.currency, r.test_mode, r.search_id, r.offer_id, r.created_by],
      ["Duffel", "ord_0000TEST1", "hold", "Held", "RZPNX8", 31.23, "USD", true, "s1", "o1", "u1"],
    );
    assert.ok(!JSON.stringify(r).includes("Testa"), "no passenger details in the record");
  });

  it("a paid instant order is Confirmed; documents are kept as TEST documents", () => {
    const r = testOrderRecord(order({ payment_status: { awaiting_payment: false }, documents: [{ type: "electronic_ticket", unique_identifier: "1234567890123", passenger_ids: ["pas_A"] }] }), { ...CTX, type: "instant" });
    assert.equal(r.status, "Confirmed");
    assert.deepEqual(r.documents, [{ type: "electronic_ticket", unique_identifier: "1234567890123", test: true }]);
  });

  it("refuses anything Duffel didn't mark as test, or without an order ID", () => {
    assert.equal(testOrderRecord(order({ live_mode: true }), CTX), null);
    assert.equal(testOrderRecord(order({ live_mode: undefined }), CTX), null);
    assert.equal(testOrderRecord(order({ id: undefined }), CTX), null);
    assert.equal(testOrderRecord(order({ booking_reference: "not a ref!" }), CTX).booking_reference, null, "an odd reference is not stored");
  });

  it("the Test Orders view shows status, amount, references, flights and payment", () => {
    const r = testOrderRecord(order(), CTX);
    const v = testOrderView({ ...r, id: "t1", created_at: "2026-11-27T21:00:00Z" }, { names: new Map([["u1", "Leo M."]]), route: "JFK → EWR, 2027-01-15" });
    assert.deepEqual(
      [v.type, v.status, v.bookingReference, v.total, v.currency, v.createdBy, v.route, v.paymentStatus, v.availableActions, v.flights],
      ["Hold", "Held", "RZPNX8", 31.23, "USD", "Leo M.", "JFK → EWR, 2027-01-15", "Awaiting payment (held)", ["cancel", "update"], ["ZZ9070 JFK→EWR 2027-01-15 10:50"]],
    );
  });
});

describe("the order action: who, confirmations, fresh check, order of work", () => {
  const a = read("src/lib/actions/duffel-orders.ts");
  const fn = a.slice(a.indexOf("export async function createDuffelTestOrder"));

  it("only admins and ticketing agents, only with Duffel test mode", () => {
    assert.match(a, /const ORDER_ROLES: AppRole\[\] = \["admin", "ticketing_agent"\];/);
    assert.match(fn, /if \(!m \|\| !ORDER_ROLES\.includes\(m\.role\)\) return invalid\("Only an admin or a ticketing agent can create test orders\."\);/);
    assert.match(fn, /if \(!duffelStatus\(\)\.ok\) return invalid/);
  });

  it("both confirmations come first, then a fresh price check, then the order, then the record", () => {
    const order = [
      "ORDER_ROLES.includes(m.role)",
      "c.fictionalPassengers !== true",
      "c.reviewed !== true",
      '.from("flight_offers")',
      '.eq("test_mode", true)',
      '.from("supplier_test_orders").select("id").eq("offer_id", stored.id)',
      "getOffer(stored.provider_offer_id)",
      "Date.parse(expiresAt) <= Date.now()",
      "priceCheck(stored, usable, checkedAt)",
      "Math.abs(usable.total - accepted.total) >= 0.005",
      "latest.identityDocumentsRequired",
      "validateTestPassengers(",
      "createOrder(body)",
      "testOrderRecord(order,",
      "storeTestOrder(record)",
    ];
    let at = -1;
    for (const s of order) { const n = fn.indexOf(s, at + 1); assert.ok(n > at, s); at = n; }
  });

  it("a changed price, an expired or unavailable offer: nothing is ordered", () => {
    assert.match(fn, /kind: "price_changed",\s*message: "The price changed since you reviewed it\. Nothing was ordered: check the new price, confirm it and try again\."/);
    assert.match(fn, /kind: "expired", message: "This offer has expired\. Nothing was ordered\. Search again\."/);
    assert.match(fn, /kind: "unavailable", message: "Duffel says this offer is no longer available\. Nothing was ordered\. Search again\."/);
  });

  it("never logs passenger details or Duffel's message (it could repeat them)", () => {
    assert.match(a, /console\.error\(`Duffel test order \$\{stage\} failed: status=\$\{i\.status \?\? "none"\} code=\$\{i\.code \?\? "none"\} request_id=\$\{i\.requestId \?\? "none"\}`\);/);
    for (const line of a.split("\n").filter((l) => /console\./.test(l))) {
      assert.ok(!/passenger|given|family|born|email|phone|input|body|message\b/i.test(line.replace(/failed: status=.*$/, "")), line.trim());
    }
  });

  it("test orders never touch bookings, PNRs, tickets or invoices", () => {
    const files = [
      "src/lib/actions/duffel-orders.ts",
      "src/lib/suppliers/duffel-orders.ts",
      "src/lib/suppliers/duffel-store.ts",
      "src/lib/data/duffel-test-orders.ts",
      "src/components/flights/TestOrderForm.tsx",
      "src/components/flights/TestOrders.tsx",
    ];
    for (const f of files) {
      const src = read(f);
      assert.ok(!/from\(\s*["'](bookings|pnr_records|tickets|invoices|passengers|booking_segments|payments)["']\s*\)/.test(src), `${f} must not touch bookings, PNRs, tickets or invoices`);
      assert.ok(!/issue_ticket|record_pnr/.test(src), f);
    }
  });

  it("only the supplier connection writes test orders, and only TEST ones", () => {
    const store = read("src/lib/suppliers/duffel-store.ts");
    assert.match(store, /if \(!admin \|\| record\.test_mode !== true\) return \{ ok: false \};/);
    const all = [];
    const walk = (d) => readdirSync(d).forEach((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : /\.(ts|tsx)$/.test(n) && all.push(join(d, n))));
    walk(fileURLToPath(new URL("../../src", import.meta.url)));
    for (const f of all.filter((x) => !x.replace(/\\/g, "/").endsWith("src/lib/suppliers/duffel-store.ts"))) {
      assert.ok(!/from\(\s*["']supplier_test_orders["']\s*\)\s*\.(insert|update|upsert|delete)/.test(readFileSync(f, "utf8")), `${f} writes supplier_test_orders`);
    }
  });
});

describe("the screens: TEST everywhere, fictional passengers, admins and ticketing only", () => {
  it("the order form warns, needs both confirmations, and explains hold vs instant", () => {
    const ui = read("src/components/flights/TestOrderForm.tsx");
    assert.match(ui, /Fictional test passengers only: never a real customer, real contact details or passport data\./);
    assert.match(ui, /disabled=\{busy \|\| !fictional \|\| !reviewed\}/);
    assert.match(ui, /setReviewed\(false\); \/\/ the new price must be reviewed and confirmed again/);
    assert.match(ui, /hold order \(no payment\)/);
    assert.match(ui, /\(TEST, not a real airline PNR\)/);
    assert.match(ui, /autoComplete="off"/, "browsers don't save fictional passenger details");
  });

  it("the Test Orders section is read-only, labelled TEST, and only for admins and ticketing agents", () => {
    const list = read("src/components/flights/TestOrders.tsx");
    assert.match(list, /TEST only: not real bookings, PNRs or tickets, and kept apart from bookings, tickets and invoices\./);
    assert.match(list, /\(TEST, not a real ticket\)/);
    assert.ok(!/<form|onClick|"use client"/.test(list), "read-only");
    const loader = read("src/lib/data/duffel-test-orders.ts");
    assert.match(loader, /export const TEST_ORDER_ROLES: AppRole\[\] = \["admin", "ticketing_agent"\];/);
    assert.match(loader, /const supabase = await createClient\(\);/);
    assert.ok(!/createAdminClient/.test(loader), "read as the signed-in user");
    const page = read("src/app/(crm)/flights/page.tsx");
    assert.match(page, /canOrder=\{duffel && testOrders\.allowed\}/);
    assert.match(page, /\{testOrders\.allowed && \(duffel \|\| testOrders\.orders\.length > 0\) && <TestOrders orders=\{testOrders\.orders\} \/>\}/);
  });
});

describe("sanitizing keeps what isn't personal", () => {
  it("airline tax labels that mention 'passenger' are kept: they are charges, not passenger details", () => {
    const clean = sanitizeOrder({ tax_breakdown: [{ description: "UK Air Passenger Duty", amount: "13.00" }], passengers: [{ id: "pas_A", given_name: "Testa" }] });
    assert.deepEqual(clean, { tax_breakdown: [{ description: "UK Air Passenger Duty", amount: "13.00" }], passengers: [{ id: "pas_A" }] });
  });
});
