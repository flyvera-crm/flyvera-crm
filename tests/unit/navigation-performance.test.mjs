// Fast sidebar navigation: tabs are prefetched (a loading boundary exists), pages don't reload whole lists
// just to check a role, and the role checks use exactly the same rules as the full loaders.
// Run with: npm run test:unit
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const page = (p) => read(`src/app/(crm)/${p}`);

describe("navigation speed", () => {
  it("has a loading boundary for the CRM pages, so Next.js prefetches each tab and switches at once", () => {
    assert.ok(existsSync(new URL("../../src/app/(crm)/loading.tsx", import.meta.url)));
    const loading = page("loading.tsx");
    assert.match(loading, /export default function Loading/);
    assert.match(loading, /role="status"/, "announced to screen readers");
    assert.ok(!/from "@\/lib\/(data|actions)\//.test(loading), "the loading screen loads no data");
  });

  it("list pages check the role without reloading every booking, lead or quotation", () => {
    for (const [file, loader] of [
      ["bookings/page.tsx", "getBookingData"],
      ["payments/page.tsx", "getBookingData"],
      ["leads/page.tsx", "getLeadData"],
      ["quotations/page.tsx", "getQuoteData"],
      ["quotations/new/page.tsx", "getQuoteData"],
      ["quotations/[id]/page.tsx", "getQuoteData"],
      ["quotations/[id]/edit/page.tsx", "getQuoteData"],
      ["bookings/[id]/page.tsx", "getBookingData"],
      ["customers/[id]/page.tsx", "getCustomerData"],
    ]) {
      assert.ok(!page(file).includes(`${loader}(`), `${file} calls ${loader}()`);
    }
  });

  it("a booking page loads only that booking's invoices, not every invoice", () => {
    const src = page("bookings/[id]/page.tsx");
    assert.ok(!src.includes("getInvoices("));
    assert.match(src, /getBookingInvoices\(ref\.dbId\)/);
    assert.match(read("src/lib/data/invoices.ts"), /if \(filter\?\.bookingId\) query = query\.eq\("booking_id", filter\.bookingId\)/);
  });
});

describe("the faster role checks use the same rules as before", () => {
  it("leads: canViewLeads uses the loader's own VIEW_ROLES", () => {
    const src = read("src/lib/data/leads.ts");
    assert.match(src, /export const canViewLeads = \(role: AppRole \| undefined\) => Boolean\(role && VIEW_ROLES\.includes\(role\)\);/);
    assert.match(src, /if \(!membership \|\| !VIEW_ROLES\.includes\(membership\.role\)\) return \{ leads: \[\], access: NO_ACCESS \};/);
  });

  it("quotations: quoteRoleAccess uses the loader's own VIEW_ROLES and EDIT_ROLES", () => {
    const src = read("src/lib/data/quotations.ts");
    assert.match(src, /canView: Boolean\(role && VIEW_ROLES\.includes\(role\)\),\n  canEdit: Boolean\(role && EDIT_ROLES\.includes\(role\)\),/);
    assert.match(src, /const canEdit = EDIT_ROLES\.includes\(membership\.role\);/);
  });

  it("bookings and payments: the same bookingAccess() the loader uses, with the same arguments", () => {
    const loader = read("src/lib/data/bookings.ts");
    assert.match(loader, /const access = bookingAccess\(membership\?\.role, user\.id\);/);
    for (const f of ["bookings/page.tsx", "payments/page.tsx"]) {
      assert.match(page(f), /const access = bookingAccess\(user\.membership\?\.role, user\.id\);/, f);
    }
  });

  it("one-row lookups keep the list's filters (agency; archived records excluded where the list excludes them)", () => {
    const quotes = read("src/lib/data/quotations.ts");
    const getRef = quotes.slice(quotes.indexOf("export const getQuoteRef"), quotes.indexOf("export const getQuoteData"));
    assert.match(getRef, /\.eq\("organization_id", membership\.organizationId\)/);
    assert.match(getRef, /\.is\("deleted_at", null\)/);
    const customers = read("src/lib/data/customers.ts");
    const getName = customers.slice(customers.indexOf("export const getCustomerName"), customers.indexOf("export const getCustomerData"));
    assert.match(getName, /\.is\("deleted_at", null\)/);
    const bookings = read("src/lib/data/bookings.ts");
    const getBookingRef = bookings.slice(bookings.indexOf("export const getBookingRef"), bookings.indexOf("export const getBookingData"));
    assert.match(getBookingRef, /\.eq\("organization_id", membership\.organizationId\)/);
  });
});
