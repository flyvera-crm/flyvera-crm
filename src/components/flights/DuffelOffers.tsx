"use client";

// Duffel TEST offers for one saved search. Everything shown (prices, flights, baggage, conditions) is
// exactly what Duffel's test environment returned, labelled TEST throughout: sandbox data, never a real
// fare or real availability. Nothing is booked here.
import { useState, useTransition } from "react";
import { checkDuffelOffer, listDuffelOffers, searchDuffelOffers, type DuffelOffersResult, type PriceCheckResult } from "@/lib/actions/duffel-search";
import { callAction } from "@/lib/action-call";
import type { OfferView } from "@/lib/suppliers/duffel-map";
import { cn, formatDate } from "@/lib/format";
import { TestOrderForm } from "@/components/flights/TestOrderForm";

type Loaded = Extract<DuffelOffersResult, { ok: true }>;

/** "2027-01-15T10:30:00" → "15 Jan 10:30" (Duffel gives local airport times; no time-zone conversion). */
function localTime(s: string | null) {
  if (!s || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) return "Not stated";
  return `${formatDate(s.slice(0, 10)).replace(/,? \d{4}$/, "")} ${s.slice(11, 16)}`;
}
/** "PT7H20M" → "7h 20m"; "P1DT2H" → "1d 2h". */
function duration(s: string | null) {
  const m = s ? /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(s) : null;
  if (!m) return null;
  return [m[1] && `${m[1]}d`, m[2] && `${m[2]}h`, m[3] && `${m[3]}m`].filter(Boolean).join(" ") || null;
}
const money = (n: number, cur: string) => `${cur} ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function DuffelOffers({ searchId, childCount, infantCount, preferredAirlines, canOrder = false }: { searchId: string; childCount: number; infantCount: number; preferredAirlines: string[]; canOrder?: boolean }) {
  const [childAges, setChildAges] = useState<string[]>(Array(childCount).fill(""));
  const [infantAges, setInfantAges] = useState<string[]>(Array(infantCount).fill(""));
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [preferredOnly, setPreferredOnly] = useState(false);
  const [busy, start] = useTransition();

  const run = (fn: () => Promise<DuffelOffersResult>, label: string) => {
    setMessage(null);
    start(async () => {
      const r = await callAction(fn, label);
      if (!r.ok) return setMessage(r.message);
      setLoaded(r);
    });
  };
  const search = () => run(() => searchDuffelOffers(searchId, { children: childAges.map(Number), infants: infantAges.map(Number) }), "Search Duffel test offers");
  const show = () => run(() => listDuffelOffers(searchId), "Show Duffel test offers");

  const offers = loaded?.offers ?? [];
  const shown = preferredOnly && preferredAirlines.length ? offers.filter((o) => o.carriers.some((c) => preferredAirlines.includes(c))) : offers;
  const agesMissing = [...childAges, ...infantAges].some((a) => a === "");

  return (
    <section className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/40 p-4" aria-label="Duffel test offers">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-md bg-amber-500 px-2 py-0.5 text-xs font-bold tracking-wide text-white">TEST</span>
        <p className="text-sm font-semibold text-navy-900">Duffel test offers</p>
        <p className="w-full text-xs text-amber-800">Duffel&apos;s test environment: sandbox data, not real fares or availability. Nothing is booked here.</p>
      </div>

      {(childCount > 0 || infantCount > 0) && (
        <div className="flex flex-wrap gap-3" aria-label="Ages Duffel needs">
          {childAges.map((a, i) => (
            <Age key={`c${i}`} id={`dfChild${searchId}${i}`} label={`Child ${i + 1} age (2–11)`} v={a} on={(x) => setChildAges(childAges.map((y, j) => (j === i ? x : y)))} />
          ))}
          {infantAges.map((a, i) => (
            <Age key={`i${i}`} id={`dfInfant${searchId}${i}`} label={`Infant ${i + 1} age (0–1)`} v={a} on={(x) => setInfantAges(infantAges.map((y, j) => (j === i ? x : y)))} />
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={search} disabled={busy || agesMissing} className="rounded-lg bg-navy-900 px-3 py-2 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-60">
          {busy ? "Asking Duffel…" : "Search Duffel (test)"}
        </button>
        {!loaded && (
          <button type="button" onClick={show} disabled={busy} className="rounded-lg border border-navy-100 bg-white px-3 py-2 text-sm font-medium text-navy-700 hover:bg-navy-50">
            Show last test results
          </button>
        )}
        {preferredAirlines.length > 0 && offers.length > 0 && (
          <label className="flex items-center gap-2 text-sm text-navy-700">
            <input type="checkbox" checked={preferredOnly} onChange={(e) => setPreferredOnly(e.target.checked)} className="size-4 accent-navy-900" />
            Preferred airlines only ({preferredAirlines.join(", ")})
          </label>
        )}
      </div>

      {message && <p className="text-sm text-rose-600">{message}</p>}
      {loaded?.notSent && loaded.notSent.length > 0 && (
        <p className="text-xs text-navy-500">Not part of Duffel&apos;s search, so check each offer yourself: {loaded.notSent.join(", ")}.</p>
      )}
      {loaded && (
        <p className="text-xs text-navy-500" data-testid="duffel-search-info">
          {loaded.search
            ? `Last Duffel test search: ${localTime(loaded.search.searchedAt.slice(0, 16))} UTC · ${loaded.search.status}${loaded.search.status === "Completed" ? ` · ${offers.length} offers` : ""}${loaded.search.error ? ` · ${loaded.search.error}` : ""}`
            : "No Duffel test search yet."}
          {loaded.skipped ? ` · ${loaded.skipped} offers left out (incomplete, or beyond the 50 cheapest)` : ""}
        </p>
      )}
      {loaded && loaded.search?.status === "Completed" && shown.length === 0 && <p className="text-sm text-navy-500">Duffel&apos;s test environment returned no offers for this search.</p>}

      {shown.length > 0 && (
        <ul className="space-y-2" aria-label="Offers">
          {shown.map((o) => (
            <Offer key={o.id} o={o} canOrder={canOrder} />
          ))}
        </ul>
      )}
    </section>
  );
}

function Age({ id, label, v, on }: { id: string; label: string; v: string; on: (v: string) => void }) {
  return (
    <label htmlFor={id} className="text-xs font-medium text-navy-600">
      {label}
      <input id={id} inputMode="numeric" maxLength={2} value={v} onChange={(e) => on(e.target.value.replace(/\D/g, ""))} className="mt-1 block h-9 w-24 rounded-lg border border-navy-100 bg-white px-2 text-sm text-navy-900" />
    </label>
  );
}

function Offer({ o: initial, canOrder }: { o: OfferView; canOrder: boolean }) {
  const [o, setO] = useState(initial);
  const [check, setCheck] = useState<Extract<PriceCheckResult, { ok: true }> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const runCheck = () => {
    setError(null);
    start(async () => {
      const r = await callAction(() => checkDuffelOffer(o.id), "Check Duffel test price");
      if (!r.ok) return setError(r.message);
      setCheck(r);
      if (r.offer) setO(r.offer);
    });
  };
  const outcome = check?.outcome;
  return (
    <li className="rounded-lg border border-navy-100 bg-white">
      <details>
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2.5 [&::-webkit-details-marker]:hidden">
          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-800">TEST</span>
          <span className="font-semibold text-navy-900">{money(o.total, o.currency)}</span>
          <span className="text-sm text-navy-600">{o.airline}</span>
          <span className="text-sm text-navy-500">
            {o.slices.map((s) => `${s.origin ?? "?"}→${s.destination ?? "?"}`).join(", ")} · {o.stops === null ? "stops not stated" : o.stops === 0 ? "direct" : `${o.stops} stop${o.stops > 1 ? "s" : ""}`}
          </span>
          {o.fareBrand && <span className="text-xs text-navy-500">{o.fareBrand}</span>}
        </summary>
        <div className="space-y-3 border-t border-navy-100 px-3 py-3 text-sm">
          <p className="text-navy-700">
            Total {money(o.total, o.currency)}
            {o.breakdown ? ` (fare ${money(o.breakdown.base, o.currency)} + taxes ${money(o.breakdown.tax, o.currency)})` : " (Duffel gave no fare / tax split)"}
            {o.expiresAt && ` · offer expires ${localTime(o.expiresAt.slice(0, 16))} UTC`}
          </p>
          {o.slices.map((s, i) => (
            <div key={i}>
              <p className="font-medium text-navy-800">
                Flight {i + 1}: {s.origin} → {s.destination}
                {duration(s.duration) && <span className="font-normal text-navy-500"> · {duration(s.duration)}</span>}
                {s.fareBrand && <span className="font-normal text-navy-500"> · {s.fareBrand}</span>}
              </p>
              <ol className="mt-1 space-y-1 text-navy-600">
                {s.segments.map((g, j) => (
                  <li key={j} className={cn("rounded bg-navy-50/50 px-2 py-1")}>
                    <span className="font-mono">
                      {g.marketingCarrier ?? "?"} {g.flightNumber ?? ""}
                    </span>{" "}
                    {g.origin} {localTime(g.departingAt)}
                    {g.originTerminal && ` (T${g.originTerminal})`} → {g.destination} {localTime(g.arrivingAt)}
                    {g.destinationTerminal && ` (T${g.destinationTerminal})`}
                    {duration(g.duration) && ` · ${duration(g.duration)}`}
                    {g.operatingCarrier && g.operatingCarrier !== g.marketingCarrier && ` · operated by ${g.operatingCarrierName ?? g.operatingCarrier}`}
                    {g.aircraft && ` · ${g.aircraft}`}
                    {g.cabin && ` · ${g.cabin}`}
                    {g.technicalStops > 0 && ` · ${g.technicalStops} technical stop${g.technicalStops > 1 ? "s" : ""}`}
                  </li>
                ))}
              </ol>
              <p className="mt-1 text-xs text-navy-500">Baggage (as Duffel states it): {o.baggage[i]?.lines.join("; ")}</p>
            </div>
          ))}
          <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-[max-content_1fr]">
            {o.conditions.map((c) => (
              <div key={c.label} className="contents">
                <dt className="font-medium text-navy-500">{c.label}</dt>
                <dd className="text-navy-800">{c.value}</dd>
              </div>
            ))}
          </dl>
          <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-[max-content_1fr]">
            <div className="contents">
              <dt className="font-medium text-navy-500">Payment</dt>
              <dd className="text-navy-800">
                {o.payment.requiresInstantPayment === null
                  ? "Not stated by Duffel"
                  : o.payment.requiresInstantPayment
                    ? "Instant payment required (can't be held)"
                    : `Can be held${o.payment.paymentRequiredBy ? `; pay by ${localTime(o.payment.paymentRequiredBy.slice(0, 16))} UTC` : ""}`}
                {o.payment.priceGuaranteeExpiresAt && ` · price guaranteed until ${localTime(o.payment.priceGuaranteeExpiresAt.slice(0, 16))} UTC`}
              </dd>
            </div>
            <div className="contents">
              <dt className="font-medium text-navy-500">ID documents</dt>
              <dd className="text-navy-800">{o.identityDocumentsRequired ? "Required for booking (passport details)" : "Not required by Duffel for booking"}</dd>
            </div>
          </dl>

          <div className="space-y-2 rounded-lg border border-navy-100 bg-navy-50/40 p-3" aria-label="Price check">
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={runCheck} disabled={busy} className="rounded-lg bg-navy-900 px-3 py-1.5 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-60">
                {busy ? "Checking with Duffel…" : "Check price now"}
              </button>
              <span className="text-xs text-navy-500">Asks Duffel for this offer&apos;s latest price and availability (test mode).</span>
            </div>
            {error && <p className="text-sm text-rose-600">{error}</p>}
            {outcome?.kind === "same" && (
              <p className="text-sm text-emerald-700" data-testid="price-same">
                Still available at {money(outcome.total, outcome.currency)}: unchanged (checked {localTime(check!.checkedAt.slice(0, 16))} UTC).
              </p>
            )}
            {outcome?.kind === "changed" && (
              <p className="text-sm font-medium text-amber-800" data-testid="price-changed">
                Price changed: was {money(outcome.before.total, outcome.before.currency)}, now {money(outcome.now.total, outcome.now.currency)} (checked{" "}
                {localTime(check!.checkedAt.slice(0, 16))} UTC). Tell the customer before going further.
              </p>
            )}
            {outcome?.kind === "gone" && (
              <p className="text-sm font-medium text-rose-700" data-testid="price-gone">
                {outcome.message}
              </p>
            )}
            {o.priceChecks.length > 0 && (
              <p className="text-xs text-navy-500">
                Earlier checks: {o.priceChecks.map((c) => `${localTime(c.at.slice(0, 16))} UTC ${money(c.total, c.currency)}`).join(" · ")}
              </p>
            )}
            <p className="text-xs text-navy-400">Duffel: a successful check doesn&apos;t guarantee the offer when booking, so booking always checks again.</p>
          </div>
          {canOrder && <TestOrderForm offer={o} onOffer={setO} />}
          <p className="text-xs text-amber-800">TEST offer from Duffel&apos;s test environment (fetched {localTime(o.fetchedAt.slice(0, 16))} UTC). Not a real fare or availability.</p>
        </div>
      </details>
    </li>
  );
}
