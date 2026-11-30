// PNR verification through an airline / supplier API, and the fallback when none is connected (migration 27).
// Database side (API function, roles, source, audit): supabase/tests section 28. No network here.
// Run with: npm run test:unit
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { apiVerificationResult, MANUAL_REQUIRED, PNR_VERIFICATION_SOURCES, pnrVerifierFor } from "@/lib/pnr-verifiers";
import { PNR_PROVIDERS } from "@/lib/ticketing-rules";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const PNR = { recordLocator: "K7Q2MX", provider: "Amadeus" };
/** A TEST-ONLY verifier, used only to check the selection logic (never registered in the app). */
const fakeVerifier = { name: "Test GDS", source: "Supplier API", handles: (p) => p === "Amadeus", lookup: async () => ({ found: true, locator: "K7Q2MX" }) };

describe("no API connected today: manual supplier verification required", () => {
  it("no PNR provider has an API connection, so every PNR falls back to the manual check", () => {
    for (const p of PNR_PROVIDERS) assert.equal(pnrVerifierFor(p), null, p);
    assert.match(read("src/lib/pnr-verifiers.ts"), /const CONNECTED_PNR_VERIFIERS: readonly PnrVerifier\[\] = \[\];/);
    assert.equal(MANUAL_REQUIRED, "Manual supplier verification required");
  });

  it("when a connection is registered, only the PNRs it handles use it", () => {
    assert.equal(pnrVerifierFor("Amadeus", [fakeVerifier]), fakeVerifier);
    assert.equal(pnrVerifierFor("Sabre", [fakeVerifier]), null);
    assert.deepEqual(PNR_VERIFICATION_SOURCES, ["Manual supplier check", "Supplier API", "Airline API"]);
  });

  it("the API action, with no connection: says so, records nothing, and points to the manual check", () => {
    const a = read("src/lib/actions/ticketing.ts");
    const fn = a.slice(a.indexOf("export async function verifyPnrWithApi"), a.indexOf("export async function saveSegment"));
    const fallback = fn.slice(fn.indexOf("if (!verifier) {"), fn.indexOf("const query ="));
    assert.match(fallback, /manualRequired: true,/);
    assert.match(fallback, /message: `\$\{MANUAL_REQUIRED\}: no airline or supplier API is connected for \$\{pnr\.provider\} PNRs\. Check \$\{pnr\.record_locator\} directly with your ticketing supplier, then record the result\.`,/);
    assert.ok(!/recordApiVerification|rpc\(|refresh\(/.test(fallback), "nothing is written or changed");
    assert.ok(fn.indexOf("if (!verifier)") < fn.indexOf("verifier.lookup("), "the API is never called without a connection");
  });

  it("the dialog shows 'Manual supplier verification required' when there's no connection, and the API button only when there is one", () => {
    const m = read("src/components/tickets/ticketing-modals.tsx");
    const verify = m.slice(m.indexOf("export function VerifyPnrModal"), m.indexOf("/* ─────────────── flight leg"));
    assert.match(verify, /\{pnr\.apiVerifier \? \(/);
    assert.match(verify, /Manual supplier verification required\.\{" "\}/);
    assert.match(verify, /\{api\.busy \? `Checking with \$\{pnr\.apiVerifier\}…` : `Check with \$\{pnr\.apiVerifier\}`\}/);
    assert.match(verify, /\{PNR_VERIFICATION_RESULTS\.map\(\(s\) => \(/, "Verified, Not found and Failed; never Pending");
    assert.match(verify, /a correct-looking locator is not enough/);
    assert.match(read("src/lib/data/ticketing.ts"), /apiVerifier: pnrVerifierFor\(r\.provider\)\?\.name,/);
  });
});

describe("an API answer becomes a result: Verified only when the supplier found the same reservation", () => {
  it("found, same record locator (case and spaces ignored): Verified, with the supplier's summary", () => {
    assert.deepEqual(apiVerificationResult(PNR, { ok: true, lookup: { found: true, locator: " k7q2mx ", summary: "2 passengers" } }, "Test GDS"), {
      status: "Verified",
      notes: "Test GDS: reservation K7Q2MX found. 2 passengers",
    });
  });

  it("not found: Not found, with the reason", () => {
    assert.deepEqual(apiVerificationResult(PNR, { ok: true, lookup: { found: false } }, "Test GDS"), { status: "Not found", notes: "Test GDS: no reservation with record locator K7Q2MX." });
  });

  it("an error, a timeout, a malformed answer or a different reservation: Failed, never Verified", () => {
    assert.deepEqual(apiVerificationResult(PNR, { ok: false, error: "timeout after 20s" }, "Test GDS"), { status: "Failed", notes: "Test GDS check failed: timeout after 20s" });
    assert.equal(apiVerificationResult(PNR, { ok: true, lookup: null }, "Test GDS").status, "Failed");
    assert.equal(apiVerificationResult(PNR, { ok: true, lookup: { found: "yes" } }, "Test GDS").status, "Failed");
    const other = apiVerificationResult(PNR, { ok: true, lookup: { found: true, locator: "ZZZ999" } }, "Test GDS");
    assert.equal(other.status, "Failed");
    assert.match(other.notes, /returned a different reservation \(ZZZ999\), so it wasn't accepted/);
    assert.equal(apiVerificationResult(PNR, { ok: true, lookup: { found: true } }, "Test GDS").status, "Failed", "found without a locator");
  });

  it("every result carries a reason the database accepts (3+ characters), with control characters removed", () => {
    for (const answer of [{ ok: false, error: "" }, { ok: true, lookup: { found: false } }, { ok: true, lookup: { found: true, locator: "K7Q2MX", summary: "a\u0000b" } }]) {
      const r = apiVerificationResult(PNR, answer, "Test GDS");
      assert.ok(r.notes.trim().length >= 3);
      assert.ok(!/[\u0000-\u001f]/.test(r.notes));
    }
  });

  it("nothing verifies a PNR from its format", () => {
    const src = read("src/lib/pnr-verifiers.ts").replace(/^\s*\/\/.*$/gm, "");
    assert.ok(!/\[A-Z0-9\]\{5,8\}|test\(pnr\.recordLocator\)|LOCATOR_RE/.test(src), "no format check decides the result");
    assert.match(src, /if \(!l\.found\) return \{ status: "Not found"/);
  });
});

describe("recording an API result: who may, how, and the history", () => {
  const a = read("src/lib/actions/ticketing.ts");
  const fn = a.slice(a.indexOf("export async function verifyPnrWithApi"), a.indexOf("export async function saveSegment"));

  it("only admins and ticketing agents may ask, checked first; the PNR must be on this booking", () => {
    const order = ['if (role !== "admin" && role !== "ticketing_agent") return { ok: false, message: "Only an admin or a ticketing agent can verify PNRs." };', "const ctx = await withBooking(bookingDbId);", '.eq("booking_id", booking.id)', "const verifier = pnrVerifierFor(", "verifier.lookup(query)", "apiVerificationResult(query, answer, verifier.name)", "recordApiVerification({"];
    let at = -1;
    for (const s of order) { const n = fn.indexOf(s, at + 1); assert.ok(n > at, s); at = n; }
  });

  it("the result is recorded by the supplier connection for the person who asked, with the connection's source", () => {
    assert.match(fn, /recordApiVerification\(\{ pnrId: pnr\.id, status: result\.status, source: verifier\.source, notes: result\.notes, requestedBy: user\.id \}\)/);
    assert.ok(!/rpc\("verify_pnr"/.test(fn), "an API result is never recorded as a manual check");
    const store = read("src/lib/suppliers/pnr-verification-store.ts");
    assert.match(store, /const admin = createAdminClient\(\);/);
    assert.match(store, /admin\.rpc\("record_pnr_api_verification", \{/);
  });

  it("only the supplier connection calls the API recording function", () => {
    const files = [];
    const walk = (d) => readdirSync(d).forEach((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : /\.(ts|tsx)$/.test(n) && files.push(join(d, n))));
    walk(fileURLToPath(new URL("../../src", import.meta.url)));
    const callers = files.filter((f) => /record_pnr_api_verification/.test(readFileSync(f, "utf8"))).map((f) => f.replace(/\\/g, "/").replace(/^.*\/src\//, "src/"));
    assert.deepEqual(callers, ["src/lib/suppliers/pnr-verification-store.ts"]);
  });

  it("the database keeps the history: each result goes on the booking timeline with its source, and pnr_records is audited", () => {
    const m = read("supabase/migrations/20261120002700_pnr_verification_sources.sql");
    assert.match(m, /format\('PNR %s %s \(manual supplier check\)', p\.record_locator, lower\(p_status::text\)\)/);
    assert.match(m, /format\('PNR %s %s \(%s\)', p\.record_locator, lower\(p_status::text\), p_source::text\)/);
    assert.match(m, /revoke execute on function public\.record_pnr_api_verification\(uuid, public\.pnr_verification_status, public\.pnr_verification_source, text, uuid\) from public, anon, authenticated;/);
    assert.match(read("supabase/migrations/20261120000900_audit.sql"), /'pnr_records'/);
  });

  it("PNR verification stays separate from ticket issue and 13-digit ticket numbers", () => {
    for (const f of ["src/lib/pnr-verifiers.ts", "src/lib/suppliers/pnr-verification-store.ts", "supabase/migrations/20261120002700_pnr_verification_sources.sql"]) {
      const src = read(f).replace(/^\s*(--|\/\/).*$/gm, ""); // the code, not its comments
      assert.ok(!/issue_ticket|ticket_number|from\("tickets"\)|public\.tickets/.test(src), f);
    }
    const fn2 = read("src/lib/actions/ticketing.ts");
    const both = fn2.slice(fn2.indexOf("export async function verifyPnr("), fn2.indexOf("export async function saveSegment"));
    assert.ok(!/tickets|ticket_number|issue_ticket/.test(both));
  });
});

describe("the badge in the booking list", () => {
  it("each PNR tag in the list shows its verification badge", () => {
    const list = read("src/components/bookings/BookingsList.tsx");
    assert.match(list, /<PnrVerificationBadge status=\{p\.verification\} title=\{`PNR \$\{p\.locator\}: \$\{VERIFICATION_LABEL\[p\.verification\]\.toLowerCase\(\)\}`\} \/>/);
    const data = read("src/lib/data/bookings.ts");
    assert.match(data, /\(record_locator, airline_locator, provider, status, verification_status\)"/);
    assert.match(data, /verification: p\.verification_status \?\? "Pending"/);
  });
});
