// SAMPLE e-ticket PDF (demonstration document) for Duffel TEST orders. The order below is a TEST-ONLY sample
// shaped like the stored supplier_test_orders.raw; it exists only in this test file.
// Run with: npm run test:unit
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PDFDocument } from "pdf-lib";
import { SAMPLE_BANNER } from "@/lib/sample-itinerary";
import { SAMPLE_TICKET_DISCLAIMER, sampleCode, sampleReference, sampleTicket, sampleTicketNumber } from "@/lib/sample-ticket";
import { sampleTicketPdf } from "@/lib/sample-ticket-pdf";
import { pdfSafe } from "@/lib/pdf-brand";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const PNR_RE = /^[A-Z0-9]{5,8}$/;
const ROW_ID = "3f2b8c1e-0d4a-4c6e-9a1b-7e5d2c3b4a10";

const segment = (over = {}) => ({
  marketing_carrier: { iata_code: "ZZ", name: "Duffel Airways" },
  marketing_carrier_flight_number: "8925",
  origin: { iata_code: "JFK", name: "John F. Kennedy International Airport" },
  destination: { iata_code: "EWR", name: "Newark Liberty International Airport" },
  departing_at: "2027-01-15T10:50:00",
  arriving_at: "2027-01-15T11:27:00",
  duration: "PT37M",
  passengers: [{ passenger_id: "pas_A", cabin_class_marketing_name: "Economy", baggages: [{ type: "checked", quantity: 1 }] }],
  ...over,
});
const order = (rawOver = {}, over = {}) => ({
  id: ROW_ID,
  provider: "Duffel",
  provider_order_id: "ord_0000TESTSAMPLE",
  order_type: "hold",
  status: "Held",
  total_amount: "31.18",
  currency: "USD",
  test_mode: true,
  created_at: "2026-11-30T19:40:00Z",
  raw: {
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
    passengers: [{ id: "pas_A", type: "adult" }],
    slices: [{ fare_brand_name: "Basic", segments: [segment()] }],
    ...rawOver,
  },
  ...over,
});

describe("SAMPLE references and ticket numbers: generated, labelled, never real-looking", () => {
  it("are stable for the same order and differ between orders", () => {
    assert.equal(sampleCode(ROW_ID), sampleCode(ROW_ID));
    assert.notEqual(sampleCode(ROW_ID), sampleCode("9a1b7e5d-2c3b-4a10-3f2b-8c1e0d4a4c6e"));
    assert.match(sampleReference(ROW_ID), /^SAMPLE-[A-HJ-NP-Z2-9]{6}$/);
    assert.match(sampleTicketNumber(ROW_ID, 0), /^SAMPLE-TKT-[A-HJ-NP-Z2-9]{6}-01$/);
  });

  it("can never take the shape of a PNR or a 13-digit ticket number, whatever the order", () => {
    for (let i = 0; i < 500; i++) {
      const id = randomUUID();
      const ref = sampleReference(id);
      const tkt = sampleTicketNumber(id, i % 9);
      assert.ok(ref.startsWith("SAMPLE-") && !PNR_RE.test(ref), ref);
      assert.ok(tkt.startsWith("SAMPLE-TKT-") && !/\d{13}/.test(tkt.replace(/\D/g, "")), tkt);
    }
  });

  it("never use the Duffel test order reference, booking reference or document numbers", () => {
    const t = sampleTicket(order());
    const ids = [t.reference, ...t.passengers.map((p) => p.ticketNumber)].join(" ");
    for (const s of ["ord_", "TESTSAMPLE", "RZPNX8", "1234567890123"]) assert.ok(!ids.includes(s), s);
  });
});

describe("passengers: fixed fictional names only", () => {
  it("names are fixed and fictional, one per passenger type, never taken from the order", () => {
    const t = sampleTicket(order({ passengers: [{ id: "pas_A", type: "adult", given_name: "Testa" }, { id: "pas_C", age: 7 }, { id: "pas_I", age: 1 }] }));
    assert.deepEqual(t.passengers.map((p) => [p.name, p.type]), [
      ["SAMPLE/PASSENGER ONE", "Adult"],
      ["SAMPLE/PASSENGER TWO", "Child (age 7)"],
      ["SAMPLE/PASSENGER THREE", "Infant (age 1)"],
    ]);
    assert.ok(!JSON.stringify(t.passengers).includes("Testa"));
  });

  it("the module takes no name from anyone: sampleTicket accepts only the stored order and offer", () => {
    assert.match(read("src/lib/sample-ticket.ts"), /export function sampleTicket\(order: StoredTestOrder, offer: StoredOffer = null\): SampleTicket \{/);
    assert.match(read("src/lib/sample-ticket.ts"), /name: `SAMPLE\/PASSENGER \$\{FICTIONAL\[i\]\}`/);
  });

  it("only for Duffel TEST orders with flights", () => {
    assert.throws(() => sampleTicket(order({}, { test_mode: false })), /no flights/);
    assert.throws(() => sampleTicket(order({ slices: [] })), /no flights/);
  });
});

describe("the PDF: valid, A4, unmistakably a demonstration document", () => {
  it("is a valid A4 PDF with SAMPLE metadata", async () => {
    const { bytes } = await sampleTicketPdf(sampleTicket(order()), "2026-11-30");
    assert.equal(Buffer.from(bytes.slice(0, 5)).toString(), "%PDF-");
    const doc = await PDFDocument.load(bytes);
    assert.equal(doc.getPageCount(), 1);
    const { width, height } = doc.getPage(0).getSize();
    assert.deepEqual([Math.round(width), Math.round(height)], [595, 842]);
    assert.match(doc.getTitle(), /SAMPLE e-ticket - SAMPLE . NOT VALID FOR TRAVEL/);
    assert.match(doc.getSubject(), /Demonstration document only\. No airline ticket has been issued\./);
  });

  it("shows the banner, watermark, disclaimer and SAMPLE labels, with the stored flight details", async () => {
    const t = sampleTicket(order());
    const { lines } = await sampleTicketPdf(t, "2026-11-30");
    const all = lines.join("\n");
    assert.ok(lines.filter((l) => l.includes(pdfSafe(SAMPLE_BANNER))).length >= 3, "banner, watermark, footer");
    assert.equal(SAMPLE_TICKET_DISCLAIMER, "Demonstration document only. No airline ticket has been issued.");
    assert.ok(lines.filter((l) => l.includes(SAMPLE_TICKET_DISCLAIMER)).length >= 3, "banner, disclaimer box, footer");
    for (const s of ["ELECTRONIC TICKET — SAMPLE", "SAMPLE REFERENCE", "SAMPLE TICKET NUMBER", "PASSENGER (FICTIONAL)", t.reference, t.passengers[0].ticketNumber, "SAMPLE/PASSENGER ONE"]) {
      assert.ok(lines.includes(s), s);
    }
    for (const s of ["ZZ 8925", "JFK", "EWR", "10:50", "11:27", "Economy", "Adult: 1 checked bag", "USD 31.18", "USD 26.42", "USD 4.76", "Duffel Airways"]) assert.ok(all.includes(s), s);
    assert.ok(lines.includes("SAMPLE"), "each flight coupon's status is SAMPLE");
  });

  it("never prints a real-looking PNR, booking reference, ticket number or a passenger's name", async () => {
    const { lines } = await sampleTicketPdf(sampleTicket(order({ passengers: [{ id: "pas_A", type: "adult", given_name: "Testa" }] })), "2026-11-30");
    const all = lines.join("\n");
    for (const s of ["RZPNX8", "1234567890123", "Testa", "BOARDING PASS"]) assert.ok(!all.includes(s), s);
    assert.ok(!/\b\d{13}\b/.test(all), "no 13-digit number anywhere");
    for (const l of lines.filter((x) => /PNR/.test(x))) assert.match(l, /not a PNR|ticket, e-ticket receipt, boarding pass, PNR/, l);
  });

  it("missing details print as 'Not provided by the supplier', never as guesses", async () => {
    const { lines } = await sampleTicketPdf(sampleTicket(order({ owner: {}, base_amount: null, slices: [{ segments: [segment({ departing_at: undefined, passengers: [] })] }] })), "2026-11-30");
    const all = lines.join("\n");
    assert.ok(all.includes("Not provided by the supplier"));
    assert.ok(all.includes("--:--"));
  });

  it("long trips flow onto more pages, each with the header, watermark and footer", async () => {
    const many = Array.from({ length: 18 }, () => ({ segments: [segment()] }));
    const { bytes, lines } = await sampleTicketPdf(sampleTicket(order({ slices: many })), "2026-11-30");
    const pages = (await PDFDocument.load(bytes)).getPageCount();
    assert.ok(pages >= 2);
    assert.equal(lines.filter((l) => l === "ELECTRONIC TICKET — SAMPLE").length, pages);
    assert.equal(lines.filter((l) => l.startsWith(`${pdfSafe(SAMPLE_BANNER)}  `)).length, pages);
  });

  it("draws no barcode, QR code or image: nothing on it looks scannable", () => {
    const src = read("src/lib/sample-ticket-pdf.ts");
    assert.ok(!/embedPng|embedJpg|drawImage|barcode|qr/i.test(src.replace(/^\/\/.*$/gm, "")));
  });
});

describe("the download: who, what is read, and isolation from real tickets and bookings", () => {
  const route = read("src/app/(crm)/flights/test-orders/[id]/ticket/route.ts");

  it("only admins and ticketing agents, checked before anything is read", () => {
    assert.match(route, /if \(!m \|\| !TEST_ORDER_ROLES\.includes\(m\.role\)\) return plain\(403, "Only an admin or a ticketing agent can open sample tickets\."\);/);
    assert.ok(route.indexOf("TEST_ORDER_ROLES.includes") < route.indexOf('.from("supplier_test_orders")'));
  });

  it("reads only TEST Duffel orders and their offer, as the signed-in user, and writes nothing", () => {
    assert.match(route, /const supabase = await createClient\(\);/);
    assert.ok(!/createAdminClient|service_role/i.test(route));
    assert.match(route, /\.eq\("test_mode", true\)\s*\.eq\("provider", "Duffel"\)/);
    assert.ok(!/\.(insert|update|upsert|delete|rpc)\(/.test(route), "read-only: nothing is recorded");
    assert.deepEqual([...new Set([...route.matchAll(/from\("([a-z_]+)"\)/g)].map((m) => m[1]))].sort(), ["flight_offers", "supplier_test_orders"]);
  });

  it("never touches bookings, tickets, PNR records, payments or invoices", () => {
    for (const f of ["src/app/(crm)/flights/test-orders/[id]/ticket/route.ts", "src/lib/sample-ticket.ts", "src/lib/sample-ticket-pdf.ts", "src/lib/pdf-brand.ts"]) {
      const src = read(f);
      assert.ok(!/from\(\s*["'](bookings|tickets|pnr_records|payments|invoices|passengers|booking_segments)["']/.test(src), f);
      assert.ok(!/issue_ticket|@\/lib\/(actions|data)\/(ticketing|bookings|invoices|payments)/.test(src), f);
    }
  });

  it("the real Tickets module doesn't use the sample ticket, and no database change was needed", () => {
    const files = [];
    const walk = (d) => readdirSync(d).forEach((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : /\.(ts|tsx)$/.test(n) && files.push(join(d, n))));
    walk(fileURLToPath(new URL("../../src", import.meta.url)));
    const users = files.filter((f) => /sample-ticket/.test(readFileSync(f, "utf8"))).map((f) => f.replace(/\\/g, "/").replace(/^.*\/src\//, "src/")).sort();
    assert.deepEqual(users, ["src/app/(crm)/flights/test-orders/[id]/ticket/route.ts", "src/lib/sample-ticket-pdf.ts"]);
    const migrations = readdirSync(fileURLToPath(new URL("../../supabase/migrations", import.meta.url)));
    assert.equal(migrations.length, 26);
    assert.ok(!migrations.some((m) => /sample|ticket_pdf/i.test(m)));
  });

  it("downloads as a clearly named SAMPLE file, never cached or indexed", () => {
    assert.match(route, /filename="FLYVERA-SAMPLE-ticket-NOT-VALID-FOR-TRAVEL-\$\{ticket\.reference\}\.pdf"/);
    assert.match(route, /"Cache-Control": "private, no-store"/);
    assert.match(route, /"X-Robots-Tag": "noindex"/);
  });

  it("the button sits with the test order (admin / ticketing section), only for eligible orders", () => {
    const ui = read("src/components/flights/TestOrders.tsx");
    assert.match(ui, /Generate Sample Ticket PDF/);
    assert.match(ui, /href=\{`\/flights\/test-orders\/\$\{o\.id\}\/ticket`\}/);
    const block = ui.slice(ui.indexOf('aria-label="Sample ticket"') - 120, ui.indexOf('aria-label="Sample ticket"'));
    assert.match(block, /\{o\.itineraryAvailable && \(/);
  });
});
