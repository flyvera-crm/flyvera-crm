"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  AIRPORT_FIELD_MAX,
  airportLabel,
  buildAirportIndex,
  displayCity,
  MIN_QUERY,
  moveHighlight,
  searchAirports,
  type Airport,
  type AirportIndex,
  type AirportRow,
} from "@/lib/airports";
import { Field, fieldA11y, inputClass } from "@/components/ui/form";
import { cn } from "@/lib/format";

// The airport list (~5,400 airports, public-domain OurAirports data) is a separate file the browser fetches
// the first time an airport field is used, so it never slows down other pages.
let indexPromise: Promise<AirportIndex> | null = null;
function loadAirports() {
  indexPromise ??= import("@/lib/airport-data.json").then((m) => buildAirportIndex(m.default as unknown as AirportRow[]));
  indexPromise.catch(() => (indexPromise = null)); // let a later focus try again
  return indexPromise;
}

type Props = {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  required?: boolean;
  placeholder?: string;
  className?: string;
};

/**
 * Departure / Arrival airport field with suggestions: type an airport name, city or IATA code, then pick
 * with the mouse or with ↑ ↓ and Enter (Esc closes the list). Picking fills the field with
 * "IATA – Airport name, City, Country". Anything can still be typed by hand.
 */
export function AirportInput({ id, label, value, onChange, error, required, placeholder, className }: Props) {
  const listId = useId();
  const [index, setIndex] = useState<AirportIndex | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listRef = useRef<HTMLUListElement>(null);

  const ensureLoaded = () => {
    if (index) return;
    loadAirports().then(
      (ix) => {
        setIndex(ix);
        setLoadFailed(false);
      },
      () => setLoadFailed(true),
    );
  };

  const query = value.trim();
  const results = useMemo(() => (index && open ? searchAirports(index, query) : []), [index, open, query]);
  const showList = open && query.length >= MIN_QUERY;
  const highlighted = active >= 0 && active < results.length ? active : -1;

  useEffect(() => {
    if (highlighted < 0) return;
    listRef.current?.querySelector(`[data-index="${highlighted}"]`)?.scrollIntoView({ block: "nearest" });
  }, [highlighted]);

  const pick = (a: Airport) => {
    onChange(airportLabel(a));
    setOpen(false);
    setActive(-1);
  };

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      ensureLoaded();
      if (!open) {
        setOpen(true);
        setActive(0);
        return;
      }
      setActive((cur) => moveHighlight(cur, e.key as "ArrowDown" | "ArrowUp", results.length));
    } else if (e.key === "Enter") {
      if (showList && highlighted >= 0) {
        e.preventDefault(); // pick the airport instead of submitting the form
        pick(results[highlighted]);
      }
    } else if (e.key === "Escape") {
      if (open) {
        e.preventDefault();
        setOpen(false);
        setActive(-1);
      }
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  }

  const optionId = (i: number) => `${listId}-opt-${i}`;
  const a11y = fieldA11y(id, { error });

  return (
    <Field id={id} label={label} required={required} error={error} className={className}>
      <div className="relative">
        <input
          {...a11y}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showList}
          aria-controls={listId}
          aria-activedescendant={showList && highlighted >= 0 ? optionId(highlighted) : undefined}
          autoComplete="off"
          spellCheck={false}
          maxLength={AIRPORT_FIELD_MAX}
          value={value}
          placeholder={placeholder}
          onFocus={ensureLoaded}
          onChange={(e) => {
            onChange(e.target.value);
            ensureLoaded();
            setOpen(true);
            setActive(0);
          }}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
          className={inputClass(!!error)}
        />
        {showList && (
          <div className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-xl border border-navy-100 bg-white shadow-lg shadow-navy-900/10">
            {!index ? (
              <p role="status" className="px-3 py-3 text-sm text-navy-500">
                {loadFailed ? "The airport list couldn't load. Type the airport yourself, or try again." : "Loading airports…"}
              </p>
            ) : results.length === 0 ? (
              <p role="status" className="px-3 py-3 text-sm text-navy-500">
                No airport found for “{query}”. Check the spelling, try the city or IATA code, or type the airport yourself.
              </p>
            ) : null}
            <ul ref={listRef} id={listId} role="listbox" aria-label={`${label} suggestions`} className={cn("max-h-72 overflow-y-auto py-1", results.length === 0 && "hidden")}>
              {results.map((a, i) => (
                <li
                  key={a.iata}
                  id={optionId(i)}
                  data-index={i}
                  role="option"
                  aria-selected={i === highlighted}
                  // mousedown, not click: keeps focus in the field so the list doesn't close first
                  onMouseDown={(e) => {
                    e.preventDefault();
                    pick(a);
                  }}
                  onMouseEnter={() => setActive(i)}
                  className={cn("flex cursor-pointer items-start gap-3 px-3 py-2", i === highlighted ? "bg-sky-brand-light" : "hover:bg-navy-50")}
                >
                  <span className="mt-0.5 w-11 shrink-0 rounded-md bg-navy-900 py-0.5 text-center font-mono text-xs font-bold text-white">{a.iata}</span>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-navy-900">{a.name}</span>
                    <span className="block text-xs text-navy-500">{[displayCity(a.city), a.country].filter(Boolean).join(", ")}</span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Field>
  );
}
