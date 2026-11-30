// PNR verification in the app (database side: supabase/tests sections 24 and 28). Same rules as verify_pnr()
// (migrations 23, 27); separate from the PNR's reservation status and from tickets.
// API path and fallback: tests/unit/pnr-verification-api.test.mjs.
// Run with: npm run test:unit
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  emptyPnr,
  emptyVerification,
  PNR_STATUSES,
  PNR_VERIFICATION_RESULTS,
  PNR_VERIFICATION_STATUSES,
  resetsVerification,
  validatePnr,
  validateVerification,
  VERIFY_NOTES_MAX,
} from "@/lib/ticketing-rules";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const migration = read("supabase/migrations/20261120002300_pnr_verification.sql");
const migration27 = read("supabase/migrations/20261120002700_pnr_verification_sources.sql");

describe("verification values match the database", () => {
  it("Pending, Verified, Not found, Failed: the database enum after migration 27, separate from the PNR status", () => {
    assert.deepEqual(PNR_VERIFICATION_STATUSES, ["Pending", "Verified", "Not found", "Failed"]);
    assert.deepEqual([...PNR_VERIFICATION_RESULTS], ["Verified", "Not found", "Failed"], "Pending is never a result");
    assert.match(migration27, /alter type public\.pnr_verification_status rename value 'Not verified' to 'Not found';/);
    assert.match(migration27, /alter type public\.pnr_verification_status add value if not exists 'Failed';/);
    assert.deepEqual(PNR_STATUSES, ["Active", "Ticketed", "Cancelled", "Expired"], "the PNR status (incl. Ticketed) is kept as it was");
    assert.equal(VERIFY_NOTES_MAX, 500);
  });
});

describe("validateVerification (same rules as verify_pnr)", () => {
  it("needs a result: Verified, Not found or Failed (never Pending)", () => {
    assert.equal(validateVerification(emptyVerification).status, "Choose Verified, Not found or Failed.");
    assert.equal(validateVerification({ status: "Pending", notes: "" }).status, "Choose Verified, Not found or Failed.");
    assert.equal(validateVerification({ status: "Not verified", notes: "x y z" }).status, "Choose Verified, Not found or Failed.", "the old name is gone");
    assert.deepEqual(validateVerification({ status: "Verified", notes: "" }), {}, "notes are optional when verified");
  });

  it("Not found and Failed need a reason of at least 3 characters", () => {
    for (const status of ["Not found", "Failed"]) {
      assert.equal(validateVerification({ status, notes: "" }).notes, "Say why the PNR was not verified.");
      assert.equal(validateVerification({ status, notes: "  ab  " }).notes, "Say why the PNR was not verified.");
      assert.deepEqual(validateVerification({ status, notes: "Supplier has no record" }), {});
    }
  });

  it("notes are limited to 500 characters", () => {
    assert.equal(validateVerification({ status: "Verified", notes: "x".repeat(501) }).notes, "Notes can be at most 500 characters.");
    assert.deepEqual(validateVerification({ status: "Verified", notes: "x".repeat(500) }), {});
  });
});

describe("PNR form: airline code", () => {
  const base = { ...emptyPnr, recordLocator: "K7Q2MX" };
  it("is optional, and must be 2 letters or digits", () => {
    assert.deepEqual(validatePnr(base), {});
    assert.deepEqual(validatePnr({ ...base, airline: "ek" }), {}, "lower case is accepted (saved upper case)");
    assert.deepEqual(validatePnr({ ...base, airline: "6E" }), {});
    for (const bad of ["E", "EKA", "E-", "é1"]) assert.equal(validatePnr({ ...base, airline: bad }).airline, "Airline codes are 2 letters or digits (e.g. EK).", bad);
  });
});

describe("resetsVerification (warns before an edit that the database will reset)", () => {
  const verified = { recordLocator: "K7Q2MX", airlineLocator: "EK5ABC", airline: "EK", provider: "Manual", verification: { status: "Verified" } };
  const same = { recordLocator: "K7Q2MX", airlineLocator: "EK5ABC", airline: "EK", provider: "Manual" };

  it("changing the record locator, airline locator, airline or provider resets a checked PNR", () => {
    for (const change of [{ recordLocator: "ZZZ999" }, { airlineLocator: "" }, { airline: "QR" }, { provider: "Amadeus" }]) {
      assert.equal(resetsVerification(verified, { ...same, ...change }), true, JSON.stringify(change));
    }
    for (const status of ["Not found", "Failed"]) assert.equal(resetsVerification({ ...verified, verification: { status } }, { ...same, airline: "QR" }), true, status);
  });

  it("the same details (ignoring case and spaces) don't, and a Pending PNR has nothing to reset", () => {
    assert.equal(resetsVerification(verified, same), false);
    assert.equal(resetsVerification(verified, { ...same, recordLocator: " k7q2mx ", airline: "ek" }), false);
    assert.equal(resetsVerification({ ...verified, verification: { status: "Pending" } }, { ...same, airline: "QR" }), false);
  });

  it("covers exactly the fields the database trigger resets on, which now also clears the source", () => {
    for (const m of [migration, migration27]) {
      assert.match(m, /\(new\.record_locator, new\.airline_locator, new\.airline, new\.provider\)\s*is distinct from \(old\.record_locator, old\.airline_locator, old\.airline, old\.provider\)/);
    }
    assert.match(migration27, /new\.verification_status := 'Pending';\s*new\.verification_source := null;/);
  });
});

describe("server action verifyPnr (manual supplier check)", () => {
  const actions = read("src/lib/actions/ticketing.ts");
  const fn = actions.slice(actions.indexOf("export async function verifyPnr("), actions.indexOf("export type ApiVerifyResult"));

  it("re-checks the input, checks the PNR is on this booking, then calls verify_pnr with its exact parameters", () => {
    const steps = [
      "const ctx = await withBooking(bookingDbId);",
      'if (!isId(pnrDbId)) return { ok: false, message: "That reservation couldn\'t be found." };',
      "const problem = first(validateVerification(v));",
      '.from("pnr_records").select("id").eq("id", pnrDbId).eq("booking_id", booking.id).maybeSingle();',
      'await supabase.rpc("verify_pnr", { p_pnr_id: pnr.id, p_status: v.status, p_notes: v.notes.trim() || null });',
      'if (error) return { ok: false, message: friendly(error, "verify this reservation") };',
      "refresh();",
    ];
    let at = -1;
    for (const s of steps) {
      const next = fn.indexOf(s, at + 1);
      assert.ok(next > at, `missing or out of order: ${s}`);
      at = next;
    }
    assert.match(migration27, /create or replace function public\.verify_pnr\(\s*p_pnr_id uuid,\s*p_status public\.pnr_verification_status,\s*p_notes\s+text\s*\)/);
  });

  it("only the three results reach the database; who, when and the source are never sent from the browser", () => {
    assert.match(fn, /status: \(PNR_VERIFICATION_RESULTS as readonly unknown\[\]\)\.includes\(r\.status\) \? \(r\.status as VerifyPnrValues\["status"\]\) : "",/);
    assert.ok(!/verified_by|verified_at|verification_source|auth\.uid/.test(fn), "the database stamps the user, time and source");
    assert.match(migration27, /verification_source = 'Manual supplier check',\s*verified_at = now\(\),\s*verified_by = auth\.uid\(\),/);
  });

  it("savePnr saves the airline code and never the verification fields", () => {
    const save = actions.slice(actions.indexOf("export async function savePnr"), actions.indexOf("export async function verifyPnr("));
    assert.match(save, /airline: v\.airline\.trim\(\)\.toUpperCase\(\) \|\| null,/);
    assert.ok(!/verification|verified_/.test(save));
  });
});

describe("data and screens", () => {
  it("the booking's PNRs load the verification columns and source, with the verifier's name from the team", () => {
    const data = read("src/lib/data/ticketing.ts");
    assert.match(data, /"id, record_locator, airline_locator, airline, provider, status, ticketing_deadline, created_at, verification_status, verification_source, verified_at, verified_by, verification_notes"/);
    assert.match(data, /by: r\.verified_by \? agentName\(team, r\.verified_by\) : undefined,/);
    assert.match(data, /source: r\.verification_source \?\? undefined,/);
  });

  it("each PNR shows its verification next to (not instead of) its status, and a 'Verify PNR' button for PNR managers on open bookings", () => {
    const panel = read("src/components/tickets/TicketingPanel.tsx");
    assert.match(panel, /<Badge tone=\{PNR_TONE\[r\.status\]\}>\{r\.status\}<\/Badge>\s*<PnrVerificationBadge status=\{r\.verification\.status\} title=\{verificationSummary\(r\.verification\)\} \/>/);
    assert.match(panel, /\{access\.canManage && !closed && \(\s*<button\s*onClick=\{\(\) => setDialog\(\{ kind: "verify", pnr: r \}\)\}/);
    assert.match(panel, />\s*Verify PNR\s*<\/button>/);
    assert.match(panel, /server\.verifyPnr\(data\.bookingDbId, dialog\.pnr\.id, v\)/);
    assert.match(panel, /onApiCheck=\{\(\) => server\.verifyPnrWithApi\(data\.bookingDbId, dialog\.pnr\.id\)\}/);
    const manage = read("src/lib/data/ticketing.ts").match(/const MANAGE_ROLES: AppRole\[\] = \[([^\]]*)\]/)[1];
    assert.equal(manage.replace(/\s/g, ""), '"admin","ticketing_agent"', "the same roles verify_pnr() allows");
  });

  it("the badge names all four results, and the summary shows the source", () => {
    const badge = read("src/components/tickets/PnrVerificationBadge.tsx");
    assert.match(badge, /Pending: "Verification pending", Verified: "Verified", "Not found": "Not found", Failed: "Check failed"/);
    assert.match(read("src/components/tickets/TicketingPanel.tsx"), /\$\{v\.source \? ` \(\$\{v\.source\}\)` : ""\}/);
  });

  it("the PNR dialog keeps the airline field and the reset warning", () => {
    const modals = read("src/components/tickets/ticketing-modals.tsx");
    assert.match(modals, /const willReset = pnr \? resetsVerification\(pnr, v\) : false;/);
    assert.match(modals, /\{willReset && \(/);
    assert.match(modals, /<input id="pnrAirlineCode" value=\{v\.airline\} maxLength=\{2\}/);
  });
});
