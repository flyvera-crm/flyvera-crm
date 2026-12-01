"use client";

import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { saveItinerary } from "@/lib/actions/itineraries";
import { callAction } from "@/lib/action-call";
import {
  CABIN_CLASSES,
  emptyItineraryForm,
  emptySegmentForm,
  firstProblem,
  itineraryToForm,
  JOURNEY_TYPES,
  MAX_SEGMENTS,
  minSegments,
  normalReference,
  parsePrice,
  PRICE_CURRENCIES,
  segmentRow,
  validateItinerary,
  withJourneyType,
  type ItineraryErrors,
  type ItineraryForm,
  type ManualItinerary,
  type SegmentForm,
} from "@/lib/itinerary-rules";
import { Card } from "@/components/ui/Card";
import { Field, fieldA11y, FormSection, inputClass } from "@/components/ui/form";
import { Icon } from "@/components/icons";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/format";
import { ItineraryView } from "./ItineraryView";
import { AirportInput } from "./AirportInput";

const STOP_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "Not specified" },
  { value: "0", label: "Non-stop" },
  { value: "1", label: "1 stop" },
  { value: "2", label: "2 stops" },
  { value: "3", label: "3 stops" },
];

/** Create (itinerary null) or edit a manual itinerary, with a live preview of what the PDF will show. */
export function ItineraryEditor({ itinerary }: { itinerary: ManualItinerary | null }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, startBusy] = useTransition();
  const [f, setF] = useState<ItineraryForm>(() => (itinerary ? itineraryToForm(itinerary) : emptyItineraryForm()));
  const [submitted, setSubmitted] = useState(false);
  const [tab, setTab] = useState<"edit" | "preview">("edit");

  const errors = validateItinerary(f);
  const fieldErr = (k: keyof ItineraryErrors["fields"]) => (submitted ? errors.fields[k] : undefined);
  const segErr = (i: number, k: keyof SegmentForm) => (submitted ? errors.segments[i]?.[k] : undefined);
  const set = <K extends keyof ItineraryForm>(k: K, v: ItineraryForm[K]) => setF((cur) => ({ ...cur, [k]: v }));
  const setSeg = (i: number, k: keyof SegmentForm, v: string) =>
    setF((cur) => ({ ...cur, segments: cur.segments.map((s, j) => (j === i ? { ...s, [k]: v } : s)) }));
  const move = (i: number, d: -1 | 1) =>
    setF((cur) => {
      const segs = [...cur.segments];
      [segs[i], segs[i + d]] = [segs[i + d], segs[i]];
      return { ...cur, segments: segs };
    });

  function submit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    const problem = firstProblem(errors);
    if (problem) {
      setTab("edit");
      toast({ tone: "info", message: <p>{problem}</p> });
      return;
    }
    startBusy(async () => {
      const r = await callAction(() => saveItinerary(itinerary?.dbId ?? null, f), "Save itinerary");
      toast({ tone: r.ok ? undefined : "info", message: <p>{r.message}</p> });
      if (r.ok && "code" in r) router.push(`/itineraries/${r.code}`);
    });
  }

  const preview = {
    code: itinerary?.code ?? null,
    status: f.status,
    journeyType: f.journeyType,
    passengerName: f.passengerName,
    passengerEmail: f.passengerEmail.trim() || null,
    passengerPhone: f.passengerPhone.trim() || null,
    airlineReference: normalReference(f.airlineReference) || null,
    notes: f.notes.trim() || null,
    contactEmail: f.contactEmail.trim() || null,
    ticketPrice: parsePrice(f.ticketPrice),
    priceCurrency: f.priceCurrency,
    segments: f.segments.map(segmentRow),
  };

  const text = (id: string, label: string, value: string, onChange: (v: string) => void, error?: string, opts: { required?: boolean; type?: string; hint?: string; placeholder?: string; className?: string; inputMode?: "decimal" } = {}) => (
    <Field id={id} label={label} required={opts.required} error={error} hint={opts.hint} className={opts.className}>
      <input
        {...fieldA11y(id, { error, hint: opts.hint })}
        type={opts.type ?? "text"}
        inputMode={opts.inputMode}
        value={value}
        placeholder={opts.placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={inputClass(!!error)}
      />
    </Field>
  );

  return (
    <form onSubmit={submit} noValidate className="space-y-6">
      <div className="flex gap-1" role="tablist" aria-label="Editor view">
        {(["edit", "preview"] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={cn(
              "rounded-lg px-3 py-1.5 text-sm font-medium transition",
              tab === t ? "bg-navy-900 text-white" : "text-navy-500 hover:bg-navy-50 hover:text-navy-900",
            )}
          >
            {t === "edit" ? "Details" : "Preview"}
          </button>
        ))}
      </div>

      {tab === "preview" ? (
        <ItineraryView it={preview} />
      ) : (
        <>
          <Card>
            <FormSection title="Passenger" description="As the passenger's name appears on their passport.">
              {text("it-name", "Passenger name", f.passengerName, (v) => set("passengerName", v), fieldErr("passengerName"), { required: true, className: "sm:col-span-2" })}
              {text("it-email", "Email", f.passengerEmail, (v) => set("passengerEmail", v), fieldErr("passengerEmail"), { type: "email" })}
              {text("it-phone", "Phone", f.passengerPhone, (v) => set("passengerPhone", v), fieldErr("passengerPhone"), { type: "tel" })}
            </FormSection>

            <FormSection title="Journey and status" description="Proposed until the airline has confirmed the booking and given you its reference.">
              <div className="sm:col-span-2">
                <p className="mb-1.5 text-sm font-medium text-navy-700">Journey type</p>
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Journey type">
                  {JOURNEY_TYPES.map((t) => (
                    <button
                      key={t}
                      type="button"
                      role="radio"
                      aria-checked={f.journeyType === t}
                      onClick={() => setF((cur) => withJourneyType(cur, t))}
                      className={cn(
                        "rounded-xl border px-4 py-2 text-sm font-semibold transition",
                        f.journeyType === t ? "border-navy-900 bg-navy-900 text-white" : "border-navy-100 text-navy-700 hover:bg-navy-50",
                      )}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>
              <Field id="it-status" label="Status" required error={fieldErr("status")}>
                <select
                  {...fieldA11y("it-status", { error: fieldErr("status") })}
                  value={f.status}
                  onChange={(e) => set("status", e.target.value as ItineraryForm["status"])}
                  className={inputClass(!!fieldErr("status"), "h-11")}
                >
                  <option value="Proposed">Proposed (not confirmed)</option>
                  <option value="Confirmed">Confirmed by the airline</option>
                </select>
              </Field>
              {text("it-ref", "Airline booking reference", f.airlineReference, (v) => set("airlineReference", v), fieldErr("airlineReference"), {
                required: f.status === "Confirmed",
                hint: "Only the reference the airline gave you. Leave empty if there isn't one yet.",
              })}
            </FormSection>

            <FormSection title="Price and contact" description="Printed on the itinerary when filled in. Leave the price empty to print none.">
              {text("it-price", "Ticket price", f.ticketPrice, (v) => set("ticketPrice", v), fieldErr("ticketPrice"), {
                inputMode: "decimal",
                placeholder: "1250.00",
                hint: f.status === "Confirmed" ? undefined : "Printed as a quoted price while the itinerary is Proposed.",
              })}
              <Field id="it-currency" label="Currency" error={fieldErr("priceCurrency")}>
                <select
                  {...fieldA11y("it-currency", { error: fieldErr("priceCurrency") })}
                  value={f.priceCurrency}
                  onChange={(e) => set("priceCurrency", e.target.value as ItineraryForm["priceCurrency"])}
                  className={inputClass(!!fieldErr("priceCurrency"), "h-11")}
                >
                  {PRICE_CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </Field>
              {text("it-contact", "Contact email", f.contactEmail, (v) => set("contactEmail", v), fieldErr("contactEmail"), {
                type: "email",
                hint: "Who the passenger should contact. Change it for this itinerary if needed, or clear it to print none.",
                className: "sm:col-span-2",
              })}
            </FormSection>
          </Card>

          <div className="space-y-4">
            {f.segments.map((s, i) => (
              <Card key={i}>
                <div className="flex items-center justify-between gap-2 border-b border-navy-50 px-5 py-3 sm:px-7">
                  <h3 className="text-sm font-semibold text-navy-900">Flight {i + 1}</h3>
                  <div className="flex gap-1">
                    <SmallButton label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
                      <Icon name="arrowUp" size={14} />
                    </SmallButton>
                    <SmallButton label="Move down" disabled={i === f.segments.length - 1} onClick={() => move(i, 1)}>
                      <Icon name="arrowDown" size={14} />
                    </SmallButton>
                    <SmallButton
                      label="Remove flight"
                      disabled={f.segments.length <= minSegments(f.journeyType)}
                      onClick={() => setF((cur) => ({ ...cur, segments: cur.segments.filter((_, j) => j !== i) }))}
                    >
                      <Icon name="close" size={14} />
                    </SmallButton>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-4 px-5 py-5 sm:grid-cols-2 sm:px-7 lg:grid-cols-4">
                  {text(`seg${i}-airline`, "Airline", s.airline, (v) => setSeg(i, "airline", v), segErr(i, "airline"), { required: true, placeholder: "Emirates", className: "lg:col-span-2" })}
                  {text(`seg${i}-flight`, "Flight number", s.flightNumber, (v) => setSeg(i, "flightNumber", v), segErr(i, "flightNumber"), { required: true, placeholder: "EK 202" })}
                  <Field id={`seg${i}-stops`} label="Stops" error={segErr(i, "stops")}>
                    <select
                      {...fieldA11y(`seg${i}-stops`, { error: segErr(i, "stops") })}
                      value={s.stops}
                      onChange={(e) => setSeg(i, "stops", e.target.value)}
                      className={inputClass(!!segErr(i, "stops"), "h-11")}
                    >
                      {STOP_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <AirportInput id={`seg${i}-from`} label="Departure airport" value={s.from} onChange={(v) => setSeg(i, "from", v)} error={segErr(i, "from")} required placeholder="Airport, city or code, e.g. Dubai or DXB" className="lg:col-span-2" />
                  <AirportInput id={`seg${i}-to`} label="Arrival airport" value={s.to} onChange={(v) => setSeg(i, "to", v)} error={segErr(i, "to")} required placeholder="Airport, city or code, e.g. London or LHR" className="lg:col-span-2" />
                  {text(`seg${i}-ddate`, "Departure date", s.departDate, (v) => setSeg(i, "departDate", v), segErr(i, "departDate"), { required: true, type: "date" })}
                  {text(`seg${i}-dtime`, "Departure time", s.departTime, (v) => setSeg(i, "departTime", v), segErr(i, "departTime"), { type: "time", hint: "Local time" })}
                  {text(`seg${i}-adate`, "Arrival date", s.arriveDate, (v) => setSeg(i, "arriveDate", v), segErr(i, "arriveDate"), { type: "date" })}
                  {text(`seg${i}-atime`, "Arrival time", s.arriveTime, (v) => setSeg(i, "arriveTime", v), segErr(i, "arriveTime"), { type: "time", hint: "Local time" })}
                  <Field id={`seg${i}-cabin`} label="Cabin class" error={segErr(i, "cabin")} className="sm:col-span-2 lg:col-span-1">
                    <select
                      {...fieldA11y(`seg${i}-cabin`, { error: segErr(i, "cabin") })}
                      value={s.cabin}
                      onChange={(e) => setSeg(i, "cabin", e.target.value)}
                      className={inputClass(!!segErr(i, "cabin"), "h-11")}
                    >
                      <option value="">Not specified</option>
                      {CABIN_CLASSES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </Field>
                  {text(`seg${i}-bag`, "Baggage", s.baggage, (v) => setSeg(i, "baggage", v), segErr(i, "baggage"), { placeholder: "1 × 23 kg checked, 7 kg cabin", className: "sm:col-span-2 lg:col-span-3" })}
                </div>
              </Card>
            ))}
            {submitted && errors.segmentsList && (
              <p className="flex items-center gap-1.5 text-sm font-medium text-rose-600">
                <Icon name="alert" size={14} /> {errors.segmentsList}
              </p>
            )}
            <button
              type="button"
              disabled={f.segments.length >= MAX_SEGMENTS}
              onClick={() => setF((cur) => ({ ...cur, segments: [...cur.segments, emptySegmentForm()] }))}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-navy-200 px-4 py-3 text-sm font-semibold text-navy-700 hover:bg-white disabled:opacity-50"
            >
              <Icon name="plus" size={16} /> Add flight
            </button>
          </div>

          <Card>
            <FormSection title="Notes" description="Printed on the itinerary, e.g. visa or check-in reminders.">
              <Field id="it-notes" label="Notes" error={fieldErr("notes")} className="sm:col-span-2">
                <textarea
                  {...fieldA11y("it-notes", { error: fieldErr("notes") })}
                  rows={3}
                  value={f.notes}
                  onChange={(e) => set("notes", e.target.value)}
                  className={inputClass(!!fieldErr("notes"), "py-2")}
                />
              </Field>
            </FormSection>
          </Card>
        </>
      )}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Link
          href={itinerary ? `/itineraries/${itinerary.code}` : "/itineraries"}
          className="rounded-xl border border-navy-100 px-4 py-2.5 text-center text-sm font-medium text-navy-700 hover:bg-navy-50"
        >
          Cancel
        </Link>
        <button type="submit" disabled={busy} className="rounded-xl bg-navy-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-navy-800 disabled:opacity-60">
          {busy ? "Saving…" : itinerary ? "Save changes" : "Save itinerary"}
        </button>
      </div>
    </form>
  );
}

function SmallButton({ label, disabled, onClick, children }: { label: string; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-8 place-items-center rounded-lg border border-navy-100 text-navy-600 hover:bg-navy-50 disabled:opacity-40"
    >
      {children}
    </button>
  );
}
