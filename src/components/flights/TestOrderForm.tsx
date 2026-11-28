"use client";

// "Create test order" for one Duffel TEST offer (admins and ticketing agents). Fictional passengers only:
// what is typed here goes to Duffel's TEST environment and is not kept in the CRM. The server always checks
// the price again first; a changed price stops the order until the agent confirms the new price.
import { useState, useTransition } from "react";
import { createDuffelTestOrder, type TestOrderResult } from "@/lib/actions/duffel-orders";
import { callAction } from "@/lib/action-call";
import { GENDERS, TITLES, type PassengerErrors, type TestPassengerInput, type TestOrderView } from "@/lib/suppliers/duffel-orders";
import type { OfferView } from "@/lib/suppliers/duffel-map";
import { cn } from "@/lib/format";

const money = (n: number, cur: string) => `${cur} ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const blank: TestPassengerInput = { title: "", givenName: "", familyName: "", bornOn: "", gender: "" };
const label = (p: OfferView["passengers"][number], i: number) => `Passenger ${i + 1} (${p.type ? p.type.replace(/_/g, " ") : p.age !== null ? (p.age < 2 ? `infant, age ${p.age}` : `child, age ${p.age}`) : "passenger"})`;

export function TestOrderForm({ offer, onOffer }: { offer: OfferView; onOffer: (o: OfferView) => void }) {
  const [open, setOpen] = useState(false);
  const [passengers, setPassengers] = useState<TestPassengerInput[]>(offer.passengers.map(() => ({ ...blank })));
  const [contact, setContact] = useState({ email: "", phone: "" });
  const [fictional, setFictional] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [result, setResult] = useState<TestOrderResult | null>(null);
  const [busy, start] = useTransition();

  if (offer.identityDocumentsRequired) {
    return <p className="text-xs text-navy-500">This test offer needs passport details, which the CRM doesn&apos;t collect, so it can&apos;t be ordered here.</p>;
  }
  const errors: PassengerErrors | undefined = result && !result.ok && "errors" in result ? result.errors : undefined;
  const set = (i: number, patch: Partial<TestPassengerInput>) => setPassengers(passengers.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const submit = () =>
    start(async () => {
      const raw = await callAction(
        () => createDuffelTestOrder(offer.id, { passengers, contact }, { fictionalPassengers: fictional, reviewed, acceptedTotal: { total: offer.total, currency: offer.currency } }),
        "Create Duffel test order",
      );
      // A lost connection comes back without a kind: nothing is known to have been ordered.
      const r: TestOrderResult = raw.ok || "kind" in raw ? raw : { ok: false, kind: "failed", message: `${raw.message} Check Test orders before trying again.` };
      setResult(r);
      if (!r.ok && r.kind === "price_changed") {
        onOffer(r.offer);
        setReviewed(false); // the new price must be reviewed and confirmed again
      }
    });

  if (result?.ok) return <Success order={result.order} />;
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-sm font-semibold text-amber-800 hover:bg-amber-50">
        Create test order…
      </button>
    );
  }
  return (
    <form
      className="space-y-3 rounded-lg border border-amber-300 bg-white p-3"
      aria-label="Create test order"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-md bg-amber-500 px-1.5 py-0.5 text-[11px] font-bold text-white">TEST</span>
        <p className="text-sm font-semibold text-navy-900">Create a Duffel test order</p>
      </div>
      <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900">
        Fictional test passengers only: never a real customer, real contact details or passport data. What you type goes to Duffel&apos;s test environment
        and is not kept in the CRM. This creates no real booking, PNR or ticket.
      </p>

      {offer.passengers.map((p, i) => {
        const e = errors?.passengers[i] ?? {};
        return (
          <fieldset key={p.id} className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <legend className="col-span-full text-xs font-medium text-navy-600">{label(p, i)}</legend>
            <Select id={`to${offer.id}t${i}`} label="Title" v={passengers[i].title} options={TITLES} on={(x) => set(i, { title: x })} error={e.title} />
            <Input id={`to${offer.id}g${i}`} label="Given name" v={passengers[i].givenName} on={(x) => set(i, { givenName: x })} error={e.givenName} />
            <Input id={`to${offer.id}f${i}`} label="Family name" v={passengers[i].familyName} on={(x) => set(i, { familyName: x })} error={e.familyName} />
            <Input id={`to${offer.id}b${i}`} label="Date of birth" type="date" v={passengers[i].bornOn} on={(x) => set(i, { bornOn: x })} error={e.bornOn} />
            <Select id={`to${offer.id}x${i}`} label="Gender" v={passengers[i].gender} options={GENDERS} on={(x) => set(i, { gender: x })} error={e.gender} />
          </fieldset>
        );
      })}
      <div className="grid gap-3 sm:grid-cols-2">
        <Input id={`to${offer.id}email`} label="Contact e-mail (fictional, @example.com)" v={contact.email} on={(x) => setContact({ ...contact, email: x })} error={errors?.contact.email} />
        <Input id={`to${offer.id}phone`} label="Contact phone (fictional, e.g. +12125550123)" v={contact.phone} on={(x) => setContact({ ...contact, phone: x })} error={errors?.contact.phone} />
      </div>

      <label className="flex items-start gap-2 text-sm text-navy-700">
        <input type="checkbox" checked={fictional} onChange={(e) => setFictional(e.target.checked)} className="mt-0.5 size-4 accent-navy-900" />
        These are fictional test passengers, not real customers.
      </label>
      <label className="flex items-start gap-2 text-sm text-navy-700">
        <input type="checkbox" checked={reviewed} onChange={(e) => setReviewed(e.target.checked)} className="mt-0.5 size-4 accent-navy-900" />
        <span>
          I&apos;ve reviewed this TEST offer and its price of <span className="font-semibold">{money(offer.total, offer.currency)}</span>. Duffel will create a{" "}
          {offer.payment.requiresInstantPayment === false ? "hold order (no payment)" : "test order paid from Duffel's test balance (this offer can't be held)"}.
        </span>
      </label>

      {result && !result.ok && (
        <p className={cn("text-sm", result.kind === "price_changed" ? "font-medium text-amber-800" : "text-rose-600")} data-testid={`order-${result.kind}`}>
          {result.kind === "price_changed"
            ? `${result.message} Was ${money(result.before.total, result.before.currency)}, now ${money(offer.total, offer.currency)}.`
            : result.message}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" disabled={busy || !fictional || !reviewed} className="rounded-lg bg-navy-900 px-3 py-2 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-60">
          {busy ? "Checking the price and ordering…" : "Create test order"}
        </button>
        <button type="button" onClick={() => setOpen(false)} disabled={busy} className="rounded-lg border border-navy-100 px-3 py-2 text-sm text-navy-700 hover:bg-navy-50">
          Cancel
        </button>
      </div>
      <p className="text-xs text-navy-400">The price and availability are checked with Duffel again before ordering. If the price changed, nothing is ordered until you confirm the new price.</p>
    </form>
  );
}

function Success({ order }: { order: TestOrderView }) {
  return (
    <div className="space-y-1 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900" data-testid="order-created">
      <p className="font-semibold">
        TEST order created in Duffel&apos;s test environment: {order.type.toLowerCase()} order, {order.status.toLowerCase()}.
      </p>
      <p>
        Duffel test order <span className="font-mono">{order.duffelOrderId}</span>
        {order.bookingReference && (
          <>
            {" "}
            · test booking reference <span className="font-mono">{order.bookingReference}</span> (TEST, not a real airline PNR)
          </>
        )}
        {order.total !== null && order.currency && ` · ${money(order.total, order.currency)}`}
      </p>
      <p className="text-xs">Listed under Test orders. Nothing was added to bookings, PNRs, tickets or invoices, and no passenger details were kept.</p>
    </div>
  );
}

function Input({ id, label, v, on, error, type }: { id: string; label: string; v: string; on: (v: string) => void; error?: string; type?: string }) {
  return (
    <label htmlFor={id} className="text-xs font-medium text-navy-600">
      {label}
      <input id={id} type={type ?? "text"} value={v} autoComplete="off" onChange={(e) => on(e.target.value)} className={cn("mt-1 block h-9 w-full rounded-lg border bg-white px-2 text-sm text-navy-900", error ? "border-rose-400" : "border-navy-100")} />
      {error && <span className="mt-0.5 block text-[11px] font-normal text-rose-600">{error}</span>}
    </label>
  );
}

function Select({ id, label, v, on, options, error }: { id: string; label: string; v: string; on: (v: string) => void; options: readonly string[]; error?: string }) {
  return (
    <label htmlFor={id} className="text-xs font-medium text-navy-600">
      {label}
      <select id={id} value={v} onChange={(e) => on(e.target.value)} className={cn("mt-1 block h-9 w-full rounded-lg border bg-white px-2 text-sm text-navy-900", error ? "border-rose-400" : "border-navy-100")}>
        <option value="">—</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
      {error && <span className="mt-0.5 block text-[11px] font-normal text-rose-600">{error}</span>}
    </label>
  );
}
