// Bookings: search, status flow, payment state, access by role, booking reference vs PNR, and the link to
// genuine supplier-issued tickets. Database side (creation from an accepted quotation, roles, one booking per
// quotation, ticket rules): supabase/tests sections 5–10, 14 and 15. All data below is fictional.
// Run with: npm run test:unit
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bookingMatches } from "@/lib/booking-search";
import { BOOKING_FLOW, bookingMoney, flightTicketsBlocker, nextStep, paymentState } from "@/lib/booking-rules";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const booking = (over = {}) => ({
  id: "FV-10481",
  customerId: "CU-1001",
  customerName: "Amélie Hartley",
  customerPhone: "+000",
  quoteId: "QT-3001",
  title: "Dubai city break",
  destination: "Dubai",
  departDate: "2027-01-15",
  returnDate: "2027-01-22",
  adults: 2,
  children: 0,
  services: [
    { id: "i1", type: "Flight", description: "Return flights LHR-DXB", quantity: 2, unitPrice: 500, cost: 400 },
    { id: "i2", type: "Hotel", description: "5 nights", quantity: 1, unitPrice: 1000, cost: 800 },
  ],
  discount: 0,
  taxRate: 0,
  status: "Pending",
  payments: [],
  depositDue: "2026-12-10",
  balanceDue: "2027-01-01",
  agent: "Sara K.",
  created: "2026-11-30",
  updated: "2026-11-30",
  history: [],
  pnrs: [],
  ...over,
});
const pay = (amount, date = "2026-12-01") => ({ id: `p${amount}`, date, amount, method: "Card" });

describe("search: booking reference, customer, quotation, supplier references and recorded PNRs", () => {
  it("finds a booking by its reference, customer (accents ignored), destination, quotation and agent", () => {
    const b = booking();
    for (const q of ["FV-10481", "fv-10481", "amelie", "Hartley Dubai", "QT-3001", "sara", "CU-1001", ""]) assert.ok(bookingMatches(b, q), q);
    for (const q of ["Paris", "FV-99999", "hartley paris"]) assert.ok(!bookingMatches(b, q), q);
  });

  it("finds a booking by a supplier reference on a service, or by an airline PNR recorded by Ticketing", () => {
    const b = booking({
      services: [{ ...booking().services[0], ref: "EKX7Q2" }],
      pnrs: [{ locator: "ABC123", airlineLocator: "ZZ9KLM", provider: "Amadeus", status: "Active" }],
    });
    for (const q of ["EKX7Q2", "abc123", "ZZ9KLM"]) assert.ok(bookingMatches(b, q), q);
    assert.ok(!bookingMatches(booking(), "ABC123"), "only recorded PNRs match, never made-up ones");
  });

  it("the list uses this search", () => {
    const ui = read("src/components/bookings/BookingsList.tsx");
    assert.match(ui, /import \{ bookingMatches \} from "@\/lib\/booking-search";/);
    assert.match(ui, /placeholder="Search booking, customer, PNR…"/);
  });
});

describe("statuses: Pending → Confirmed → Ticketed → Completed, or Cancelled", () => {
  it("follows the flow, with Cancelled outside it", () => {
    assert.deepEqual(BOOKING_FLOW, ["Pending", "Confirmed", "Ticketed", "Completed"]);
    assert.equal(nextStep(booking({ status: "Cancelled" }), "2026-12-01"), null);
    assert.equal(nextStep(booking({ status: "Completed" }), "2026-12-01"), null);
  });

  it("Pending: confirm only once a deposit is recorded", () => {
    assert.deepEqual(nextStep(booking(), "2026-12-01"), { next: "Confirmed", action: "Confirm booking", blocker: "Record the deposit first." });
    assert.equal(nextStep(booking({ payments: [pay(500)] }), "2026-12-01").blocker, undefined);
  });

  it("Confirmed: tickets only with every supplier reference, the full balance, and every flight passenger ticketed", () => {
    const confirmed = booking({ status: "Confirmed", payments: [pay(2000)] });
    assert.match(nextStep(confirmed, "2026-12-01").blocker, /Add supplier references for 2 services first\./);
    const refs = booking({ status: "Confirmed", payments: [pay(500)], services: booking().services.map((s) => ({ ...s, ref: "REF1" })) });
    assert.equal(nextStep(refs, "2026-12-01").blocker, "Collect the full balance before issuing tickets.");
    const paid = { ...refs, payments: [pay(2000)], ticketing: { visible: true, passengers: 2, ticketedPassengers: 1 } };
    assert.equal(nextStep(paid, "2026-12-01").blocker, "Record issued tickets for 1 passenger first.");
    assert.equal(nextStep({ ...paid, ticketing: { visible: true, passengers: 2, ticketedPassengers: 2 } }, "2026-12-01").blocker, undefined);
  });

  it("a flight booking can't be ticketed by a role that can't see tickets, or without passengers", () => {
    assert.equal(flightTicketsBlocker(booking({ ticketing: { visible: false, passengers: 2, ticketedPassengers: 2 } })), "Ticketing issues the flight tickets and completes this step.");
    assert.equal(flightTicketsBlocker(booking({ ticketing: { visible: true, passengers: 0, ticketedPassengers: 0 } })), "Add the passengers and record their flight tickets first.");
  });

  it("Ticketed: completed only after the trip ends", () => {
    const t = booking({ status: "Ticketed" });
    assert.equal(nextStep(t, "2027-01-20").blocker, "Available after the trip ends.");
    assert.equal(nextStep(t, "2027-01-23").blocker, undefined);
  });

  it("the server re-checks the same rules, and a cancelled or completed booking can't be cancelled", () => {
    const a = read("src/lib/actions/bookings.ts");
    assert.match(a, /const step = nextStep\(booking, today\(\)\);[\s\S]*?if \(step\.blocker\) return \{ ok: false, message: `\$\{step\.action\}: \$\{step\.blocker\}` \};/);
    assert.match(a, /if \(booking\.status === "Cancelled" \|\| booking\.status === "Completed"\)\s*return \{ ok: false, message: `A \$\{booking\.status\.toLowerCase\(\)\} booking can't be cancelled\.` \};/);
    assert.match(a, /if \(typeof reason !== "string" \|\| !CANCEL_REASONS\.includes\(reason\)\) return \{ ok: false, message: "Choose a cancellation reason\." \};/);
  });
});

describe("money: fare, payments and payment state", () => {
  it("totals come from the services; the balance is what's left to pay", () => {
    const m = bookingMoney(booking({ payments: [pay(500)] }));
    assert.deepEqual([m.total, m.paid, m.balance, m.cost], [2000, 500, 1500, 1200]);
    assert.equal(bookingMoney(booking({ status: "Cancelled", payments: [pay(500)] })).balance, 0, "nothing more is due on a cancelled booking");
  });

  it("payment state: unpaid, part paid, overdue, paid in full, cancelled", () => {
    assert.equal(paymentState(booking(), "2026-12-01"), "Unpaid");
    assert.equal(paymentState(booking(), "2026-12-11"), "Overdue", "no deposit by its due date");
    assert.equal(paymentState(booking({ payments: [pay(500)] }), "2026-12-11"), "Part paid");
    assert.equal(paymentState(booking({ payments: [pay(500)] }), "2027-01-02"), "Overdue", "balance not paid by its due date");
    assert.equal(paymentState(booking({ payments: [pay(2000)] }), "2027-01-02"), "Paid in full");
    assert.equal(paymentState(booking({ status: "Cancelled" }), "2027-01-02"), "Cancelled");
  });
});

describe("creation: only from an accepted quotation, linked to its customer and quotation", () => {
  const a = read("src/lib/actions/bookings.ts");
  const fn = a.slice(a.indexOf("export async function createBookingFromQuote"), a.indexOf("export async function advanceBooking"));
  const sql = read("supabase/migrations/20261120001500_bookings_and_payment_corrections.sql");

  it("the action checks the inputs, then lets the database create the booking all or nothing", () => {
    assert.match(fn, /if \(typeof customerCode !== "string" \|\| !\/\^CU-\\d\+\$\/\.test\(customerCode\)\) return \{ ok: false, message: "Choose the customer first\." \};/);
    assert.match(fn, /supabase\.rpc\("create_booking_from_quotation", \{\s*p_quotation_id: quoteDbId,\s*p_customer_id: customer\.id,/);
    assert.match(fn, /if \(error\.code === "23505"\) return \{ ok: false, message: "This quotation has already been booked\." \};/);
  });

  it("the database accepts only an Accepted quotation of the same customer, copying its fare and currency", () => {
    assert.match(sql, /if q\.status <> 'Accepted' then\s*raise exception 'Only accepted quotations can be booked\.'/);
    assert.match(sql, /raise exception 'This quotation belongs to a different customer\.'/);
    assert.match(sql, /q\.adults, q\.children, q\.discount, q\.tax_rate, q\.currency,/);
    assert.match(read("supabase/migrations/20261120000600_operations.sql"), /create unique index bookings_quotation_uidx on public\.bookings \(quotation_id\) where quotation_id is not null;/);
  });

  it("the New booking screen lists only accepted, not-yet-booked quotations", () => {
    const ui = read("src/components/bookings/NewBooking.tsx");
    assert.match(ui, /const ready = quotes\.filter\(\(q\) => q\.status === "Accepted" && !bookedQuoteIds\.has\(q\.id\)\);/);
  });
});

describe("access by role (the screen; Row Level Security has the final say)", () => {
  const data = read("src/lib/data/bookings.ts");
  const roles = (name) => JSON.parse(data.match(new RegExp(`const ${name}: AppRole\\[\\] = (\\[[^\\]]*\\]);`))[1].replace(/'/g, '"'));

  it("admins and ticketing agents can view, create, edit and manage services; ticketing sees suppliers", () => {
    for (const r of ["admin", "ticketing_agent"]) {
      for (const list of ["ALL_ROLES", "CREATE_ROLES", "EDIT_ROLES", "SERVICE_ROLES", "SUPPLIER_ROLES", "TICKETING_VIEW_ROLES"]) assert.ok(roles(list).includes(r), `${r} in ${list}`);
    }
  });

  it("support sees bookings without money; finance can't create; only admins and finance record payments", () => {
    assert.ok(roles("ALL_ROLES").includes("support_agent"));
    assert.ok(!roles("MONEY_ROLES").includes("support_agent"));
    assert.ok(!roles("CREATE_ROLES").includes("finance_manager"));
    assert.deepEqual(roles("RECORD_MONEY_ROLES"), ["admin", "finance_manager"]);
  });

  it("matches the database: finance can't create bookings, only admins delete them", () => {
    const rls = read("supabase/migrations/20261120001000_rls_policies.sql");
    assert.match(rls, /create policy "bookings: create by role"[\s\S]*?not private\.has_role\(organization_id, 'finance_manager'\)/);
    assert.match(rls, /create policy "bookings: admins delete" on public\.bookings\s*for delete to authenticated using \(private\.has_role\(organization_id, 'admin'\)\);/);
  });

  it("every booking change runs as the signed-in user, never the service role", () => {
    const a = read("src/lib/actions/bookings.ts");
    assert.ok(!/createAdminClient|service_role/i.test(a));
    assert.match(a, /return \{ supabase: await createClient\(\), orgId: user\.membership\.organizationId \};/);
  });
});

describe("booking reference vs PNR, and the link to genuine supplier-issued tickets", () => {
  const data = read("src/lib/data/bookings.ts");

  it("the booking reference is the agency's own FV- number; PNRs are a separate list, only as recorded", () => {
    assert.match(read("src/app/(crm)/bookings/[id]/page.tsx"), /if \(!\/\^FV-\\d\+\$\/\.test\(id\)\) notFound\(\);/);
    assert.match(data, /"pnrs:pnr_records!pnr_records_booking_id_organization_id_fkey\(record_locator, airline_locator, provider, status, verification_status\)"/);
    assert.match(data, /pnrs: ticketsVisible\s*\? \(row\.pnrs \?\? \[\]\)\.map\(\(p\) => \(\{ locator: p\.record_locator, airlineLocator: p\.airline_locator \?\? undefined, provider: p\.provider, status: p\.status, verification: p\.verification_status \?\? "Pending" \}\)\)\s*: \[\],/);
    const ui = read("src/components/bookings/BookingsList.tsx");
    assert.match(ui, /<span className="font-mono" title="Booking reference">\{b\.id\}<\/span>/);
    assert.match(ui, /PNR \{p\.locator\}/);
  });

  it("nothing in Bookings invents or writes a PNR or a ticket number", () => {
    for (const f of ["src/lib/actions/bookings.ts", "src/lib/data/bookings.ts", "src/lib/booking-rules.ts", "src/lib/booking-search.ts", "src/components/bookings/BookingsList.tsx", "src/components/bookings/BookingView.tsx", "src/components/bookings/NewBooking.tsx"]) {
      const src = read(f);
      assert.ok(!/from\("(pnr_records|tickets)"\)\.(insert|update|upsert)/.test(src), `${f} writes PNRs or tickets`);
      assert.ok(!/issue_ticket|record_locator:\s*["'`]/.test(src), `${f} makes up a PNR or ticket`);
    }
  });

  it("bookings connect to real tickets: tickets need the booking, a PNR and a confirmed booking; supplier-API numbers are marked", () => {
    assert.match(data, /"tix:tickets!tickets_booking_id_organization_id_fkey\(passenger_id, status\)/);
    const t = read("supabase/migrations/20261120002400_supplier_safe_flights.sql");
    assert.match(t, /raise exception 'Tickets can only be recorded on a confirmed booking\.'/);
    assert.match(t, /raise exception 'Link the ticket to the airline reservation \(PNR\) it was issued on\.'/);
    assert.match(t, /create type public\.ticket_number_source as enum \('Manual from supplier document', 'Supplier API'\);/);
  });
});
