// Airport search for the Itinerary Generator's Departure / Arrival fields. Pure: no data is imported here.
// The data (src/lib/airport-data.json, built by scripts/build-airports.mjs from the public-domain
// OurAirports database) is loaded by the browser only when an airport field is used.
//
// Searches IATA code, airport name, city and country, plus the CRM's existing place names
// (src/lib/travel-codes.ts: "bombay" → BOM, "heathrow" → LHR…). Accents and case are ignored.
import { PLACES } from "@/lib/travel-codes";

/** [IATA code, airport name, city, country, size: 0 large, 1 medium, 2 small] */
export type AirportRow = [string, string, string, string, number];

export type Airport = { iata: string; name: string; city: string; country: string; size: number };

/** The itinerary's airport fields hold at most 80 characters (database rule, migration 28). */
export const AIRPORT_FIELD_MAX = 80;
export const MIN_QUERY = 2;
export const MAX_RESULTS = 8;

export const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** "Paris (Roissy-en-France, Val-d'Oise)" → "Paris" (the district stays searchable, not displayed). */
export const displayCity = (city: string) => city.replace(/\s*\(.*\)\s*$/, "").trim();

export type AirportIndex = { airports: Airport[]; hay: string[]; byCode: Map<string, number> };

export function buildAirportIndex(rows: readonly AirportRow[]): AirportIndex {
  const airports = rows.map(([iata, name, city, country, size]) => ({ iata, name, city, country, size }));
  return {
    airports,
    hay: airports.map((a) => ` ${fold(`${a.iata} ${a.name} ${a.city} ${a.country}`)} `),
    byCode: new Map(airports.map((a, i) => [a.iata, i])),
  };
}

/**
 * Each multi-airport city's main international airport, listed first among equal matches
 * ("london" → Heathrow before Gatwick). The data has no passenger numbers, so this is the tie-break.
 */
export const MAIN_AIRPORTS = new Set([
  "LHR", "JFK", "CDG", "HND", "ICN", "PVG", "PEK", "GRU", "GIG", "IST", "DXB", "MXP", "FCO", "SVO", "ORD", "IAD",
  "BKK", "CGK", "KUL", "KIX", "TPE", "EZE", "YYZ", "YUL", "BRU", "ARN", "OSL", "BER", "DME", "TLV", "MNL", "DEL",
  "BOM", "MEX", "BOG", "LIM", "SCL", "JNB", "CAI", "LOS", "NBO", "ADD", "SYD", "MEL", "AKL", "SIN", "HKG", "DOH",
  "AUH", "RUH", "JED", "KHI", "LHE", "DAC", "CMB", "AMS", "FRA", "MUC", "MAD", "BCN", "ZRH", "VIE", "CPH", "DUB",
  "LAX", "SFO", "MIA", "ATL", "DFW", "IAH", "SEA", "BOS", "YVR", "SGN", "HAN", "CAN", "CTU", "SZX",
]);

/**
 * IATA metropolitan-area codes used by the CRM's place names (travel-codes.ts: "tokyo" → TYO) and the
 * airports each one covers, main airport first. So "tokyo" finds Narita too, and "new york" finds Newark.
 */
export const METRO_AIRPORTS: Record<string, string[]> = {
  TYO: ["HND", "NRT"], OSA: ["KIX", "ITM", "UKB"], SPK: ["CTS", "OKD"], SEL: ["ICN", "GMP"], BJS: ["PEK", "PKX"],
  JKT: ["CGK", "HLP"], LON: ["LHR", "LGW", "STN", "LTN", "LCY", "SEN"], PAR: ["CDG", "ORY", "BVA"], TCI: ["TFS", "TFN"],
  ROM: ["FCO", "CIA"], MIL: ["MXP", "LIN", "BGY"], STO: ["ARN", "BMA", "NYO", "VST"], REK: ["KEF", "RKV"],
  BUH: ["OTP", "BBU"], MOW: ["SVO", "DME", "VKO"], NYC: ["JFK", "EWR", "LGA"], WAS: ["IAD", "DCA", "BWI"],
  CHI: ["ORD", "MDW"], DTT: ["DTW"], YTO: ["YYZ", "YTZ"], YMQ: ["YUL"], SAO: ["GRU", "CGH", "VCP"], RIO: ["GIG", "SDU"],
  BUE: ["EZE", "AEP"],
};

/** Existing CRM place names (lower case, no accents) for each airport code, e.g. LHR ← "heathrow". */
const ALIASES: [string, string][] = Object.entries(PLACES).map(([k, code]) => [fold(k), code]);

/**
 * Up to `limit` airports for what was typed, best first:
 * exact IATA code, then code / city / name starting with it, then any word starting with it.
 * Every typed word must match. Among equals: the city's main airport, then larger airports.
 */
export function searchAirports(index: AirportIndex, query: string, limit = MAX_RESULTS): Airport[] {
  const q = fold(query);
  if (q.length < MIN_QUERY) return [];
  const words = q.split(" ");
  const scores = new Map<number, number>();
  const bump = (i: number, s: number) => scores.set(i, Math.max(scores.get(i) ?? 0, s));

  index.hay.forEach((h, i) => {
    if (!words.every((w) => h.includes(` ${w}`))) return; // every word starts a word somewhere
    const a = index.airports[i];
    const code = a.iata.toLowerCase();
    const city = fold(displayCity(a.city)); // "Paris (Roissy-en-France…)" counts as "Paris"
    const name = fold(a.name);
    let s = 10;
    if (code === q) s = 100;
    else if (q.length <= 3 && code.startsWith(q)) s = 60;
    else if (city === q) s = 70;
    else if (city.startsWith(q)) s = 55;
    else if (name.startsWith(q)) s = 50;
    else if (h.includes(` ${q}`)) s = 30;
    bump(i, s);
  });
  // The CRM's own place names ("bombay", "heathrow", "jeddah"…): the airport they point to.
  for (const [alias, code] of ALIASES) {
    if (alias === q || (q.length >= 3 && alias.startsWith(q))) {
      (METRO_AIRPORTS[code] ?? [code]).forEach((c, k) => {
        const i = index.byCode.get(c);
        if (i !== undefined) bump(i, (alias === q ? 75 : 45) - k);
      });
    }
  }

  const main = (i: number) => (MAIN_AIRPORTS.has(index.airports[i].iata) ? 0 : 1);
  return [...scores.entries()]
    .sort(
      ([i, s], [j, t]) =>
        t - s || main(i) - main(j) || index.airports[i].size - index.airports[j].size || index.airports[i].name.localeCompare(index.airports[j].name),
    )
    .slice(0, limit)
    .map(([i]) => index.airports[i]);
}

/**
 * What goes into the itinerary field when an airport is picked: "DXB – Dubai International Airport, Dubai,
 * United Arab Emirates". The city is left out when the airport name already says it; the city, then the
 * country, are dropped (and finally the name shortened) only if needed to fit the 80-character field.
 */
export function airportLabel(a: Airport): string {
  const city = displayCity(a.city);
  const showCity = city && !fold(a.name).includes(fold(city));
  const tries = [
    [a.name, showCity ? city : "", a.country],
    [a.name, a.country],
    [a.name],
  ];
  for (const parts of tries) {
    const label = `${a.iata} – ${parts.filter(Boolean).join(", ")}`;
    if (label.length <= AIRPORT_FIELD_MAX) return label;
  }
  return `${`${a.iata} – ${a.name}`.slice(0, AIRPORT_FIELD_MAX - 1).trimEnd()}…`;
}

/** Keyboard movement in the suggestion list: wraps around; -1 means nothing highlighted. */
export function moveHighlight(current: number, key: "ArrowDown" | "ArrowUp" | "Home" | "End", count: number): number {
  if (count === 0) return -1;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  if (key === "ArrowDown") return current < 0 || current >= count - 1 ? 0 : current + 1;
  return current <= 0 ? count - 1 : current - 1;
}
