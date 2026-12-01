// Builds src/lib/airport-data.json (used by the Itinerary Generator's airport autocomplete) from the
// OurAirports open data (public domain, https://ourairports.com/data/). No network access here: download
// the two files yourself, then run:
//
//   curl -L -o airports.csv  https://davidmegginson.github.io/ourairports-data/airports.csv
//   curl -L -o countries.csv https://davidmegginson.github.io/ourairports-data/countries.csv
//   node scripts/build-airports.mjs airports.csv countries.csv
//
// Keeps airports with a 3-letter IATA code that are large or medium airports, or smaller ones with
// scheduled passenger service. Leaves out heliports, closed airfields and duplicates. Each entry is
// [IATA code, airport name, city, country, size] where size is 0 (large), 1 (medium) or 2 (small).
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Parses CSV text (quoted fields, "" escapes, commas and newlines inside quotes) into rows of fields. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const records = (text) => {
  const [head, ...rows] = parseCsv(text);
  return rows.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
};

const SIZE = { large_airport: 0, medium_airport: 1, small_airport: 2, seaplane_base: 2 };

/**
 * Known errors in the OurAirports data, fixed by the airport's OurAirports ident (its ICAO code), so a refresh
 * keeps the fix. Each was checked against OpenFlights (same airport, same coordinates) before adding it here.
 *   UAFM Manas International Airport, Bishkek: OurAirports says BSZ; the IATA code is FRU.
 *   KPBI Palm Beach International Airport, West Palm Beach: OurAirports says DJT (and renamed it); the IATA code is PBI.
 */
export const CORRECTIONS = {
  UAFM: { iata: "FRU", name: "Manas International Airport" },
  KPBI: { iata: "PBI", name: "Palm Beach International Airport" },
};
const tidy = (s) => s.replace(/\s+/g, " ").trim();

export function buildAirports(airportsCsv, countriesCsv) {
  const countries = new Map(records(countriesCsv).map((c) => [c.code, tidy(c.name)]));
  const best = new Map();
  for (const a of records(airportsCsv)) {
    const fix = CORRECTIONS[a.ident];
    if (fix) Object.assign(a, { iata_code: fix.iata, name: fix.name });
    const iata = a.iata_code.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(iata) || !(a.type in SIZE)) continue;
    const size = SIZE[a.type];
    const scheduled = a.scheduled_service === "yes";
    if (size === 2 && !scheduled) continue;
    const entry = { iata, name: tidy(a.name), city: tidy(a.municipality), country: countries.get(a.iso_country) ?? a.iso_country, size, scheduled };
    if (!entry.name) continue;
    const prev = best.get(iata);
    // One entry per code: prefer scheduled service, then the larger airport.
    if (!prev || (entry.scheduled && !prev.scheduled) || (entry.scheduled === prev.scheduled && entry.size < prev.size)) best.set(iata, entry);
  }
  return [...best.values()].sort((x, y) => x.iata.localeCompare(y.iata)).map((e) => [e.iata, e.name, e.city, e.country, e.size]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [airportsPath, countriesPath] = process.argv.slice(2);
  if (!airportsPath || !countriesPath) {
    console.error("Usage: node scripts/build-airports.mjs airports.csv countries.csv");
    process.exit(1);
  }
  const data = buildAirports(readFileSync(airportsPath, "utf8"), readFileSync(countriesPath, "utf8"));
  const out = fileURLToPath(new URL("../src/lib/airport-data.json", import.meta.url));
  writeFileSync(out, `[\n${data.map((e) => JSON.stringify(e)).join(",\n")}\n]\n`);
  console.log(`Wrote ${data.length} airports to src/lib/airport-data.json`);
}
