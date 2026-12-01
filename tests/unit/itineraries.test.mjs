// Itinerary Generator (manual itineraries): validation, stored shape, PDF content and labelling, access and
// separation from the other modules. The passenger and flights below are made up for this test file only.
// Run with: npm run test:unit
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import {
  CABIN_CLASSES,
  DEFAULT_CONTACT_EMAIL,
  emptyItineraryForm,
  emptySegmentForm,
  firstProblem,
  formFromInput,
  itineraryRow,
  itineraryToForm,
  JOURNEY_TYPES,
  mapItinerary,
  minSegments,
  NOT_A_TICKET,
  NOT_PROVIDED,
  parsePrice,
  PRICE_CURRENCIES,
  priceLabel,
  PROPOSED_LABEL,
  routeSummary,
  SEGMENT_KEYS,
  stopsLabel,
  validateItinerary,
  withJourneyType,
} from "@/lib/itinerary-rules";
import { itineraryPdf } from "@/lib/itinerary-pdf";
import { canUseItineraries, ITINERARY_ROLES } from "@/lib/itinerary-rules";
import { sidebarSections } from "@/config/navigation";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const segment = (over = {}) => ({
  ...emptySegmentForm(),
  airline: "Emirates",
  flightNumber: "ek  202",
  from: "DXB Dubai International",
  to: "JFK New York",
  departDate: "2027-03-10",
  departTime: "08:30",
  arriveDate: "2027-03-10",
  arriveTime: "14:25",
  stops: "0",
  baggage: "2 x 23 kg checked",
  ...over,
});
const form = (over = {}) => ({ ...emptyItineraryForm(), passengerName: "Test Passenger", segments: [segment()], ...over });

describe("itinerary validation", () => {
  it("accepts a complete one-way itinerary", () => {
    assert.equal(firstProblem(validateItinerary(form())), null);
  });

  it("needs the passenger name and, per flight, airline, flight number, from, to and departure date", () => {
    const e = validateItinerary(form({ passengerName: " ", segments: [emptySegmentForm()] }));
    assert.ok(e.fields.passengerName);
    assert.deepEqual(Object.keys(e.segments[0]).sort(), ["airline", "departDate", "flightNumber", "from", "to"]);
    assert.equal(firstProblem(e), "Enter the passenger's name.");
  });

  it("leaves times, arrival date, stops and baggage optional", () => {
    const s = segment({ departTime: "", arriveDate: "", arriveTime: "", stops: "", baggage: "" });
    assert.equal(firstProblem(validateItinerary(form({ segments: [s] }))), null);
  });

  it("checks email, phone, flight number, dates and times", () => {
    const e = validateItinerary(
      form({ passengerEmail: "nope", passengerPhone: "call me", segments: [segment({ flightNumber: "flight 2", departDate: "2027-02-30", departTime: "25:10", to: "dxb dubai international" })] }),
    );
    assert.ok(e.fields.passengerEmail && e.fields.passengerPhone);
    assert.ok(e.segments[0].flightNumber && e.segments[0].departDate && e.segments[0].departTime && e.segments[0].to);
  });

  it("round-trip and multi-city need at least two flights; switching type only adds empty flights", () => {
    assert.match(firstProblem(validateItinerary(form({ journeyType: "Round-trip" }))), /at least two flights: out and back/);
    assert.match(firstProblem(validateItinerary(form({ journeyType: "Multi-city" }))), /at least two flights/);
    const switched = withJourneyType(form(), "Round-trip");
    assert.equal(switched.segments.length, 2);
    assert.deepEqual(switched.segments[0], segment(), "the existing flight is kept as it was");
    assert.deepEqual(switched.segments[1], emptySegmentForm(), "the new flight is empty, not copied or reversed");
    assert.equal(withJourneyType(switched, "One-way").segments.length, 2, "nothing is removed");
  });

  it("Proposed is the default; Confirmed needs the airline booking reference the agent enters", () => {
    assert.equal(emptyItineraryForm().status, "Proposed");
    assert.match(firstProblem(validateItinerary(form({ status: "Confirmed" }))), /airline booking reference/);
    assert.equal(firstProblem(validateItinerary(form({ status: "Confirmed", airlineReference: "x7k 2qp" }))), null);
    assert.match(firstProblem(validateItinerary(form({ airlineReference: "AB-1" }))), /5–8 letters and numbers/);
  });
});

describe("stored shape", () => {
  it("stores only the known segment keys, normalised, with empty details as null (never filled in)", () => {
    const row = itineraryRow(form({ airlineReference: " x7k2qp ", segments: [segment({ departTime: "", stops: "", baggage: " " })] }));
    assert.deepEqual(Object.keys(row.segments[0]).sort(), [...SEGMENT_KEYS].sort());
    assert.equal(row.segments[0].flightNumber, "EK 202");
    assert.equal(row.segments[0].departTime, null);
    assert.equal(row.segments[0].stops, null);
    assert.equal(row.segments[0].baggage, null);
    assert.equal(row.airline_reference, "X7K2QP");
    assert.equal(row.passenger_email, null);
    assert.equal(row.status, "Proposed");
    assert.ok(!("code" in row) && !("created_by" in row) && !("organization_id" in row), "set by the server and database");
  });

  it("reads untrusted input field by field, dropping anything unknown (e.g. a ticket number)", () => {
    const f = formFromInput({ ...form(), status: "Ticketed", ticketNumber: "1762345678901", segments: [{ ...segment(), pnr: "ZZZ999", ticketNumber: "1" }] });
    assert.equal(f.status, "");
    assert.ok(!("ticketNumber" in f));
    assert.deepEqual(Object.keys(f.segments[0]).sort(), Object.keys(emptySegmentForm()).sort());
    assert.ok(firstProblem(validateItinerary(f)), "an unknown status is refused");
  });

  it("maps a database row back, keeping missing details missing", () => {
    const it = mapItinerary({
      id: "00000000-0000-4000-8000-000000000001",
      code: "IT-5001",
      status: "Proposed",
      journey_type: "One-way",
      passenger_name: "Test Passenger",
      passenger_email: null,
      passenger_phone: null,
      airline_reference: null,
      segments: [{ airline: "Qatar Airways", flightNumber: "QR 1", from: "DOH", to: "LHR", departDate: "2027-05-01" }],
      notes: null,
      created_at: "2026-12-01T10:00:00Z",
      updated_at: "2026-12-01T10:00:00Z",
      created_by: null,
      updated_by: null,
    });
    assert.deepEqual(it.segments[0], { airline: "Qatar Airways", flightNumber: "QR 1", from: "DOH", to: "LHR", departDate: "2027-05-01", departTime: null, arriveDate: null, arriveTime: null, stops: null, baggage: null, cabin: null }, "an itinerary saved before cabin class existed reads as not specified");
    assert.equal(stopsLabel(null), NOT_PROVIDED);
    assert.equal(stopsLabel(0), "Non-stop");
    assert.equal(routeSummary([{ from: "DXB", to: "LHR" }, { from: "LHR", to: "DXB" }]), "DXB → LHR → DXB");
  });
});

describe("itinerary PDF", () => {
  const stored = (over = {}) => ({
    code: "IT-5001",
    status: "Proposed",
    journeyType: "Round-trip",
    passengerName: "Test Passenger",
    passengerEmail: "test.passenger@example.com",
    passengerPhone: null,
    airlineReference: null,
    notes: "Bring your passport.",
    segments: itineraryRow(form({ segments: [segment(), segment({ flightNumber: "EK 201", from: "JFK New York", to: "DXB Dubai International", departDate: "2027-03-20", departTime: "", arriveTime: "", stops: "", baggage: "" })] })).segments,
    ...over,
  });

  it("labels a Proposed itinerary on every page and never claims a ticket", async () => {
    const { bytes, lines } = await itineraryPdf(stored(), "2026-12-01");
    const doc = await PDFDocument.load(bytes);
    assert.ok(doc.getPageCount() >= 1);
    const all = lines.join("\n");
    assert.ok(lines.filter((l) => l === PROPOSED_LABEL).length >= 2 * doc.getPageCount(), "banner and watermark on every page");
    assert.ok(lines.some((l) => l.includes(NOT_A_TICKET)), "every page says it isn't a ticket");
    assert.match(all, /Not yet issued/);
    assert.ok(!lines.includes("CONFIRMED"), "no Confirmed banner");
    assert.match(doc.getTitle(), /PROPOSED/);
  });

  it("prints only what was entered: missing details read 'Not provided'", async () => {
    const { lines } = await itineraryPdf(stored(), "2026-12-01");
    const all = lines.join("\n");
    for (const s of ["Test Passenger", "test.passenger@example.com", "EK 202", "EK 201", "Emirates", "DXB Dubai International", "JFK New York", "08:30", "14:25", "Non-stop", "Baggage: 2 x 23 kg checked", "Bring your passport.", "IT-5001"]) {
      assert.ok(all.includes(s), `shows ${s}`);
    }
    assert.ok(all.includes("Stops: not provided"));
    assert.ok(all.includes(`Baggage: ${NOT_PROVIDED}`));
    assert.ok(all.includes("Departure time not provided"));
    assert.ok(lines.includes(NOT_PROVIDED), "the missing phone");
    assert.ok(!/\b\d{13}\b/.test(all), "no ticket-number-like values");
  });

  it("a Confirmed itinerary shows the airline booking reference the agent entered, with no Proposed marks", async () => {
    const { lines } = await itineraryPdf(stored({ status: "Confirmed", airlineReference: "X7K2QP" }), "2026-12-01");
    assert.ok(!lines.includes(PROPOSED_LABEL));
    assert.ok(lines.includes("CONFIRMED"));
    assert.ok(lines.some((l) => l.includes("Airline booking reference X7K2QP")));
  });

  it("adds pages for long itineraries", async () => {
    const many = Array.from({ length: 12 }, (_, i) => segment({ flightNumber: `EK ${300 + i}` }));
    const { bytes } = await itineraryPdf(stored({ journeyType: "Multi-city", segments: itineraryRow(form({ segments: many })).segments }), "2026-12-01");
    assert.ok((await PDFDocument.load(bytes)).getPageCount() > 1);
  });
});

describe("Return journeys and cabin class", () => {
  it("Return is a journey type of its own that needs just one flight, separate from Round-trip", () => {
    assert.deepEqual(JOURNEY_TYPES, ["One-way", "Return", "Round-trip", "Multi-city"]);
    assert.equal(minSegments("Return"), 1);
    assert.equal(minSegments("Round-trip"), 2);
    assert.equal(firstProblem(validateItinerary(form({ journeyType: "Return" }))), null);
    assert.equal(withJourneyType(form(), "Return").segments.length, 1, "switching to Return adds no flight");
    assert.equal(itineraryRow(form({ journeyType: "Return" })).journey_type, "Return");
  });

  it("cabin class is optional: one of the four classes, or not specified (never filled in)", () => {
    assert.deepEqual(CABIN_CLASSES, ["Economy", "Premium Economy", "Business Class", "First Class"]);
    assert.equal(emptySegmentForm().cabin, "");
    assert.equal(itineraryRow(form()).segments[0].cabin, null, "not specified is stored as null");
    for (const c of CABIN_CLASSES) {
      const f = form({ segments: [segment({ cabin: c })] });
      assert.equal(firstProblem(validateItinerary(f)), null, c);
      assert.equal(itineraryRow(f).segments[0].cabin, c);
    }
    assert.match(firstProblem(validateItinerary(form({ segments: [segment({ cabin: "Luxury" })] }))), /Choose a cabin class/);
    assert.equal(formFromInput({ ...form(), segments: [segment({ cabin: "Business Class" })] }).segments[0].cabin, "Business Class");
  });

  it("an edited itinerary keeps each flight's cabin class", () => {
    const saved = mapItinerary({
      id: "00000000-0000-4000-8000-000000000002",
      code: "IT-5002",
      status: "Proposed",
      journey_type: "Return",
      passenger_name: "Test Passenger",
      passenger_email: null,
      passenger_phone: null,
      airline_reference: null,
      segments: [{ airline: "Emirates", flightNumber: "EK 1", from: "LHR", to: "DXB", departDate: "2027-05-01", cabin: "First Class" }],
      notes: null,
      created_at: "2026-12-01T10:00:00Z",
      updated_at: "2026-12-01T10:00:00Z",
      created_by: null,
      updated_by: null,
    });
    assert.equal(saved.journeyType, "Return");
    assert.equal(saved.segments[0].cabin, "First Class");
    assert.equal(itineraryToForm(saved).segments[0].cabin, "First Class");
  });

  it("the PDF shows the journey type and each flight's cabin class (or that it wasn't provided)", async () => {
    const segments = itineraryRow(form({ segments: [segment({ cabin: "Business Class" }), segment({ flightNumber: "EK 3", cabin: "" })] })).segments;
    const { lines } = await itineraryPdf(
      { code: "IT-5003", status: "Proposed", journeyType: "Return", passengerName: "Test Passenger", passengerEmail: null, passengerPhone: null, airlineReference: null, notes: null, segments },
      "2026-12-01",
    );
    const all = lines.join("\n");
    assert.ok(lines.includes("Return"), "journey type box");
    assert.match(all, /Cabin: Business Class/);
    assert.match(all, /Cabin: Not provided/);
  });
});

describe("ticket price and contact email", () => {
  const dbRow = (over = {}) => ({
    id: "00000000-0000-4000-8000-000000000004",
    code: "IT-5004",
    status: "Proposed",
    journey_type: "Return",
    passenger_name: "Test Passenger",
    passenger_email: null,
    passenger_phone: null,
    airline_reference: null,
    segments: [{ airline: "Emirates", flightNumber: "EK 1", from: "LHR", to: "DXB", departDate: "2027-05-01", cabin: "Economy" }],
    notes: null,
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-01T10:00:00Z",
    created_by: null,
    updated_by: null,
    ...over,
  });
  const pdfInput = (over = {}) => ({
    code: "IT-5004",
    status: "Proposed",
    journeyType: "One-way",
    passengerName: "Test Passenger",
    passengerEmail: null,
    passengerPhone: null,
    airlineReference: null,
    notes: null,
    segments: itineraryRow(form()).segments,
    contactEmail: null,
    ticketPrice: null,
    priceCurrency: null,
    ...over,
  });

  it("a new itinerary starts with the Flyvera contact email, no price and USD", () => {
    const f = emptyItineraryForm();
    assert.equal(DEFAULT_CONTACT_EMAIL, "flyveratravel@yahoo.com");
    assert.equal(f.contactEmail, DEFAULT_CONTACT_EMAIL);
    assert.equal(f.ticketPrice, "");
    assert.equal(f.priceCurrency, "USD");
    assert.deepEqual(PRICE_CURRENCIES, ["USD", "CAD", "GBP"]);
    const row = itineraryRow(form());
    assert.equal(row.contact_email, DEFAULT_CONTACT_EMAIL);
    assert.equal(row.ticket_price, null);
    assert.equal(row.price_currency, null, "no currency is stored without a price");
  });

  it("the contact email can be changed or cleared per itinerary, and must be valid when given", () => {
    assert.equal(itineraryRow(form({ contactEmail: " sales@example.com " })).contact_email, "sales@example.com");
    assert.equal(itineraryRow(form({ contactEmail: "  " })).contact_email, "", "cleared on purpose is stored as empty, not null");
    assert.equal(firstProblem(validateItinerary(form({ contactEmail: "" }))), null);
    assert.match(firstProblem(validateItinerary(form({ contactEmail: "flyvera at yahoo" }))), /valid contact email/);
  });

  it("the price is optional: a number of 0 or more with up to two decimals, in USD, CAD or GBP", () => {
    for (const [typed, stored] of [["1250", 1250], ["1250.5", 1250.5], ["1,250.50", 1250.5], [" 0 ", 0], ["9999999999.99", 9999999999.99]]) {
      const f = form({ ticketPrice: typed, priceCurrency: "CAD" });
      assert.equal(firstProblem(validateItinerary(f)), null, typed);
      assert.equal(itineraryRow(f).ticket_price, stored, typed);
      assert.equal(itineraryRow(f).price_currency, "CAD");
    }
    for (const bad of ["-5", "12.345", "abc", "1e5", "$100", "12345678901"]) {
      assert.match(firstProblem(validateItinerary(form({ ticketPrice: bad }))), /price as a number/, bad);
      assert.equal(parsePrice(bad), null, bad);
    }
    assert.match(firstProblem(validateItinerary(form({ priceCurrency: "EUR" }))), /USD, CAD or GBP/);
    const f = formFromInput({ ...form(), ticketPrice: "99", priceCurrency: "EUR", contactEmail: "a@b.co" });
    assert.equal(f.priceCurrency, "", "an unknown currency from outside is refused");
    assert.equal(f.ticketPrice, "99");
    assert.equal(f.contactEmail, "a@b.co");
  });

  it("an itinerary saved before these fields existed reads with none, shows none, and offers the default when edited", () => {
    const old = mapItinerary(dbRow());
    assert.equal(old.contactEmail, null);
    assert.equal(old.ticketPrice, null);
    assert.equal(old.priceCurrency, null);
    const f = itineraryToForm(old);
    assert.equal(f.contactEmail, DEFAULT_CONTACT_EMAIL);
    assert.equal(f.ticketPrice, "");
    assert.equal(f.journeyType, "Return", "Return is kept");
    assert.equal(f.segments[0].cabin, "Economy", "cabin class is kept");
  });

  it("an edited itinerary keeps its price, currency and contact email, including a cleared one", () => {
    const it = mapItinerary(dbRow({ contact_email: "", ticket_price: 899.99, price_currency: "GBP" }));
    assert.equal(it.contactEmail, "");
    const f = itineraryToForm(it);
    assert.equal(f.contactEmail, "", "a cleared contact email isn't put back");
    assert.equal(f.ticketPrice, "899.99");
    assert.equal(f.priceCurrency, "GBP");
    assert.equal(mapItinerary(dbRow({ ticket_price: "1250.00", price_currency: "CAD" })).ticketPrice, 1250, "numeric sent as text is read too");
  });

  it("formats the price with its currency code", () => {
    assert.equal(priceLabel(1250, "USD"), "USD 1,250.00");
    assert.equal(priceLabel(1250.5, "CAD"), "CAD 1,250.50");
    assert.equal(priceLabel(0, "GBP"), "GBP 0.00");
    assert.equal(priceLabel(null, "USD"), null);
  });

  it("the PDF prints the price with its currency and the contact email", async () => {
    const { lines } = await itineraryPdf(pdfInput({ contactEmail: "flyveratravel@yahoo.com", ticketPrice: 1250.5, priceCurrency: "CAD" }), "2026-12-01");
    assert.ok(lines.includes("QUOTED TICKET PRICE"), "labelled as quoted while Proposed");
    assert.ok(lines.includes("CAD 1,250.50"));
    assert.ok(lines.includes("CONTACT EMAIL"));
    assert.ok(lines.includes("flyveratravel@yahoo.com"));
    assert.ok(lines.some((l) => l.includes(NOT_A_TICKET)), "still says it isn't a receipt or invoice");
    const confirmed = await itineraryPdf(pdfInput({ status: "Confirmed", airlineReference: "X7K2QP", ticketPrice: 640, priceCurrency: "GBP" }), "2026-12-01");
    assert.ok(confirmed.lines.includes("TICKET PRICE"));
    assert.ok(confirmed.lines.includes("GBP 640.00"));
    assert.ok(!confirmed.lines.includes("CONTACT EMAIL"), "no contact email entered, none printed");
  });

  it("the PDF of an itinerary without them prints neither (as before)", async () => {
    for (const over of [{}, { contactEmail: "" }]) {
      const { lines } = await itineraryPdf(pdfInput(over), "2026-12-01");
      assert.ok(!lines.some((l) => /TICKET PRICE|CONTACT EMAIL/.test(l)));
    }
  });

  it("the preview shows the same price and contact email", () => {
    const view = read("src/components/itineraries/ItineraryView.tsx");
    assert.match(view, /priceLabel\(it\.ticketPrice, it\.priceCurrency\)/);
    assert.match(view, /priceHeading\(it\.status\)/);
    assert.match(view, /Contact email/);
    const editor = read("src/components/itineraries/ItineraryEditor.tsx");
    assert.match(editor, /contactEmail: f\.contactEmail\.trim\(\) \|\| null/);
    assert.match(editor, /ticketPrice: parsePrice\(f\.ticketPrice\)/);
  });
});

describe("access and separation", () => {
  it("only admins and ticketing agents use itineraries", () => {
    assert.deepEqual(ITINERARY_ROLES, ["admin", "ticketing_agent"]);
    for (const r of ["sales_manager", "sales_agent", "finance_manager", "support_agent", undefined]) assert.equal(canUseItineraries(r), false, String(r));
  });

  it("is in the sidebar as Itinerary Generator", () => {
    const item = sidebarSections.flatMap((s) => s.items).find((i) => i.href === "/itineraries");
    assert.equal(item?.label, "Itinerary Generator");
  });

  const files = [
    "src/lib/itinerary-rules.ts",
    "src/lib/itinerary-pdf.ts",
    "src/lib/data/itineraries.ts",
    "src/lib/actions/itineraries.ts",
    "src/app/(crm)/itineraries/page.tsx",
    "src/app/(crm)/itineraries/new/page.tsx",
    "src/app/(crm)/itineraries/[code]/page.tsx",
    "src/app/(crm)/itineraries/[code]/edit/page.tsx",
    "src/app/(crm)/itineraries/[code]/pdf/route.ts",
    "src/components/itineraries/ItineraryEditor.tsx",
    "src/components/itineraries/ItineraryView.tsx",
    "src/components/itineraries/ItinerariesList.tsx",
  ];

  it("reads and writes only manual_itineraries, never other modules' tables or code", () => {
    for (const f of files) {
      const src = read(f);
      const tables = [...src.matchAll(/\.from\(\s*["']([a-z_]+)["']\s*\)/g)].map((m) => m[1]);
      assert.ok(tables.every((t) => t === "manual_itineraries"), `${f} uses ${tables}`);
      assert.ok(!/@\/lib\/(data|actions)\/(quotations|bookings|ticketing|invoices|duffel|duffel-test-orders|duffel-orders)\b/.test(src), `${f} imports another module`);
      assert.ok(!/@\/components\/(quotations|bookings|tickets|invoices|flights)\//.test(src), `${f} uses another module's screens`);
    }
  });

  it("checks the role before reading or writing", () => {
    const action = read("src/lib/actions/itineraries.ts");
    assert.ok(action.indexOf("canUseItineraries") < action.indexOf('.from("manual_itineraries")'));
    const route = read("src/app/(crm)/itineraries/[code]/pdf/route.ts");
    assert.ok(route.indexOf("canUseItineraries") < route.indexOf("getItinerary(code)"));
    assert.ok(!/\.delete\(/.test(action), "no delete");
  });
});
