// Airport autocomplete for the Itinerary Generator: the dataset, search, the text a picked airport fills in,
// keyboard movement, and the itinerary form / PDF with picked airports.
// Run with: npm run test:unit
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import { AIRPORT_FIELD_MAX, airportLabel, buildAirportIndex, displayCity, moveHighlight, searchAirports } from "@/lib/airports";
import { emptyItineraryForm, emptySegmentForm, firstProblem, itineraryRow, validateItinerary } from "@/lib/itinerary-rules";
import { itineraryPdf } from "@/lib/itinerary-pdf";
import { buildAirports, parseCsv } from "../../scripts/build-airports.mjs";

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const rows = JSON.parse(read("src/lib/airport-data.json"));
const index = buildAirportIndex(rows);
const codes = (q, n) => searchAirports(index, q, n).map((a) => a.iata);
const byCode = (c) => index.airports[index.byCode.get(c)];

describe("airport dataset (OurAirports, public domain)", () => {
  it("covers airports worldwide, one entry per IATA code, each with name, country and size", () => {
    assert.ok(rows.length > 5000, `${rows.length} airports`);
    assert.equal(new Set(rows.map((r) => r[0])).size, rows.length, "codes are unique");
    for (const [iata, name, , country, size] of rows) {
      assert.match(iata, /^[A-Z]{3}$/);
      assert.ok(name && country, iata);
      assert.ok([0, 1, 2].includes(size), iata);
    }
    for (const [code, city, country] of [
      ["DXB", "Dubai", "United Arab Emirates"],
      ["LHR", "London", "United Kingdom"],
      ["JFK", "New York", "United States"],
      ["BOM", "Mumbai", "India"],
      ["KHI", "Karachi", "Pakistan"],
      ["DAC", "Dhaka", "Bangladesh"],
      ["NBO", "Nairobi", "Kenya"],
      ["GRU", "São Paulo", "Brazil"],
      ["SYD", "Sydney", "Australia"],
      ["HND", "Tokyo", "Japan"],
      ["MLE", "Malé", "Maldives"],
    ]) {
      const a = byCode(code);
      assert.ok(a, code);
      assert.equal(displayCity(a.city), city, `${code} city`);
      assert.equal(a.country, country, `${code} country`);
    }
  });

  it("has the corrected codes for Bishkek (FRU) and West Palm Beach (PBI), and not the source's wrong ones", () => {
    assert.deepEqual(rows.find((r) => r[0] === "FRU"), ["FRU", "Manas International Airport", "Bishkek", "Kyrgyzstan", 0]);
    assert.deepEqual(rows.find((r) => r[0] === "PBI"), ["PBI", "Palm Beach International Airport", "West Palm Beach", "United States", 0]);
    for (const wrong of ["BSZ", "DJT"]) assert.ok(!rows.some((r) => r[0] === wrong), `${wrong} removed`);
    assert.equal(rows.filter((r) => r[1] === "Manas International Airport").length, 1, "one Manas entry");
    assert.equal(rows.filter((r) => r[2] === "West Palm Beach" && r[4] === 0).length, 1, "one main West Palm Beach entry");
  });

  it("the build script applies the corrections by airport ident, so a refresh keeps them", () => {
    const head = '"id","ident","type","name","latitude_deg","longitude_deg","elevation_ft","continent","iso_country","iso_region","municipality","scheduled_service","icao_code","iata_code","gps_code","local_code","home_link","wikipedia_link","keywords"';
    const airports = [
      head,
      '1,"UAFM","large_airport","Manas International Airport",0,0,0,"AS","KG","KG-C","Bishkek","yes","UCFM","BSZ",,,,,',
      '2,"KPBI","large_airport","Renamed Airport",0,0,0,"NA","US","US-FL","West Palm Beach","yes","KDJT","DJT",,,,,',
    ].join("\n");
    const countries = '"id","code","name","continent","wikipedia_link","keywords"\n1,"KG","Kyrgyzstan","AS",,\n2,"US","United States","NA",,';
    assert.deepEqual(buildAirports(airports, countries), [
      ["FRU", "Manas International Airport", "Bishkek", "Kyrgyzstan", 0],
      ["PBI", "Palm Beach International Airport", "West Palm Beach", "United States", 0],
    ]);
  });

  it("the build script keeps passenger airports with IATA codes and drops heliports, closed fields and unscheduled strips", () => {
    const airports = [
      '"id","ident","type","name","latitude_deg","longitude_deg","elevation_ft","continent","iso_country","iso_region","municipality","scheduled_service","icao_code","iata_code","gps_code","local_code","home_link","wikipedia_link","keywords"',
      '1,"A","large_airport","Big ""Quoted"", Airport",0,0,0,"AS","AE","AE-DU","Dubai","yes",,"AAA",,,,,',
      '2,"B","heliport","Pad",0,0,0,"AS","AE","AE-DU","Dubai","no",,"BBB",,,,,',
      '3,"C","closed","Old Field",0,0,0,"AS","AE","AE-DU","Dubai","no",,"CCC",,,,,',
      '4,"D","small_airport","Strip",0,0,0,"AS","AE","AE-DU","Dubai","no",,"DDD",,,,,',
      '5,"E","small_airport","Island Strip",0,0,0,"AS","MV","MV-X","Maafushi","yes",,"EEE",,,,,',
      '6,"F","medium_airport","No Code",0,0,0,"AS","AE","AE-DU","Dubai","yes",,,,,,,',
    ].join("\n");
    const countries = '"id","code","name","continent","wikipedia_link","keywords"\n1,"AE","United Arab Emirates","AS",,\n2,"MV","Maldives","AS",,';
    assert.deepEqual(buildAirports(airports, countries), [
      ["AAA", 'Big "Quoted", Airport', "Dubai", "United Arab Emirates", 0],
      ["EEE", "Island Strip", "Maafushi", "Maldives", 2],
    ]);
    assert.deepEqual(parseCsv('a,"b,c","d\ne"\n1,2,3'), [["a", "b,c", "d\ne"], ["1", "2", "3"]]);
  });
});

describe("airport search", () => {
  it("finds by IATA code, exact code first", () => {
    assert.equal(codes("DXB")[0], "DXB");
    assert.equal(codes("lhr")[0], "LHR");
    assert.equal(codes("jfk")[0], "JFK");
  });

  it("finds by city, bigger airports first", () => {
    assert.equal(codes("dubai")[0], "DXB");
    assert.ok(codes("dubai").includes("DWC"));
    const london = codes("london");
    assert.equal(london[0], "LHR");
    for (const c of ["LGW", "STN", "LCY"]) assert.ok(london.includes(c), c);
    assert.ok(["JFK", "LGA"].every((c) => codes("new york").includes(c)));
  });

  it("finds every airport of a metro area, main airport first (even when the data names a suburb as the city)", () => {
    assert.deepEqual(codes("new york", 3), ["JFK", "EWR", "LGA"], "Newark's city is Newark in the data");
    assert.deepEqual(codes("tokyo", 2), ["HND", "NRT"], "Narita's city is Narita in the data");
    assert.equal(codes("paris")[0], "CDG", "the data names CDG's city 'Paris (Roissy-en-France…)'");
    assert.deepEqual(codes("osaka", 2), ["KIX", "ITM"]);
    assert.deepEqual(codes("buenos aires", 2), ["EZE", "AEP"]);
  });

  it("every main-airport and metro-area code exists in the data", async () => {
    const { MAIN_AIRPORTS, METRO_AIRPORTS } = await import("@/lib/airports");
    const missing = [...MAIN_AIRPORTS, ...Object.values(METRO_AIRPORTS).flat()].filter((c) => !index.byCode.has(c));
    assert.deepEqual(missing, []);
  });

  it("finds by airport name and by the CRM's own place names", () => {
    assert.equal(codes("heathrow")[0], "LHR");
    assert.equal(codes("hamad")[0], "DOH");
    assert.equal(codes("changi")[0], "SIN");
    assert.equal(codes("bombay")[0], "BOM", "old name from travel-codes.ts");
    assert.equal(codes("calcutta")[0], "CCU");
  });

  it("finds Bishkek and West Palm Beach under their correct codes", () => {
    for (const q of ["FRU", "bishkek", "manas international"]) assert.equal(codes(q)[0], "FRU", q);
    assert.ok(codes("manas").includes("FRU"), "'manas' alone also matches Manassas (MNZ), but lists Manas too");
    for (const q of ["PBI", "west palm beach", "palm beach international"]) assert.equal(codes(q)[0], "PBI", q);
    assert.deepEqual(codes("BSZ"), []);
    assert.deepEqual(codes("DJT"), []);
    assert.equal(airportLabel(byCode("FRU")), "FRU – Manas International Airport, Bishkek, Kyrgyzstan");
    assert.equal(airportLabel(byCode("PBI")), "PBI – Palm Beach International Airport, West Palm Beach, United States");
  });

  it("ignores accents, case and punctuation, and needs every word", () => {
    assert.equal(codes("sao paulo guarulhos")[0], "GRU");
    assert.equal(codes("SÃO PAULO")[0], "GRU");
    assert.equal(codes("male")[0], "MLE");
    assert.ok(!codes("london heathrow").includes("LGW"));
  });

  it("returns nothing for one character or a place that doesn't exist (the field then shows 'No airport found')", () => {
    assert.deepEqual(codes("d"), []);
    assert.deepEqual(codes("qzxqzx"), []);
    assert.ok(codes("dub").length <= 8, "at most 8 suggestions");
  });
});

describe("picking an airport", () => {
  it("fills 'IATA – Airport name, City, Country', skipping the city when the name already says it", () => {
    assert.equal(airportLabel(byCode("LHR")), "LHR – London Heathrow Airport, United Kingdom");
    assert.equal(airportLabel(byCode("DXB")), "DXB – Dubai International Airport, United Arab Emirates");
    assert.equal(airportLabel(byCode("JFK")), "JFK – John F. Kennedy International Airport, New York, United States");
    assert.equal(airportLabel(byCode("CDG")), "CDG – Charles de Gaulle International Airport, Paris, France");
  });

  it("always fits the itinerary's 80-character airport field, for every airport", () => {
    for (const a of index.airports) {
      const label = airportLabel(a);
      assert.ok(label.length <= AIRPORT_FIELD_MAX, `${a.iata}: ${label}`);
      assert.ok(label.startsWith(`${a.iata} – `), a.iata);
    }
  });

  it("a picked departure and arrival pass the itinerary checks and are stored as shown", () => {
    const seg = { ...emptySegmentForm(), airline: "Emirates", flightNumber: "EK 1", from: airportLabel(byCode("DXB")), to: airportLabel(byCode("LHR")), departDate: "2027-03-10" };
    const form = { ...emptyItineraryForm(), passengerName: "Test Passenger", segments: [seg] };
    assert.equal(firstProblem(validateItinerary(form)), null);
    assert.equal(itineraryRow(form).segments[0].from, "DXB – Dubai International Airport, United Arab Emirates");
  });

  it("keyboard: ↓ and ↑ move through the suggestions and wrap around", () => {
    assert.equal(moveHighlight(-1, "ArrowDown", 3), 0);
    assert.equal(moveHighlight(2, "ArrowDown", 3), 0);
    assert.equal(moveHighlight(0, "ArrowUp", 3), 2);
    assert.equal(moveHighlight(1, "ArrowUp", 3), 0);
    assert.equal(moveHighlight(1, "Home", 3), 0);
    assert.equal(moveHighlight(0, "End", 3), 2);
    assert.equal(moveHighlight(0, "ArrowDown", 0), -1);
  });
});

describe("itinerary PDF with picked airports", () => {
  it("prints long airport names in full over two lines, without cutting them", async () => {
    const from = airportLabel(byCode("GRU"));
    const to = airportLabel(byCode("BOM"));
    assert.ok(from.length > 60 && to.length > 50);
    const row = itineraryRow({
      ...emptyItineraryForm(),
      passengerName: "Test Passenger",
      segments: [{ ...emptySegmentForm(), airline: "Sample Airline", flightNumber: "XX 1", from, to, departDate: "2027-03-10" }],
    });
    const { bytes, lines } = await itineraryPdf({ code: "IT-5001", status: "Proposed", journeyType: "One-way", passengerName: "Test Passenger", passengerEmail: null, passengerPhone: null, airlineReference: null, notes: null, segments: row.segments }, "2026-12-01");
    assert.equal((await PDFDocument.load(bytes)).getPageCount(), 1);
    const joined = lines.join(" ");
    for (const word of [...from.split(" "), ...to.split(" ")].filter((w) => w.length > 3)) {
      assert.ok(joined.includes(word.replace(/[ãé]/g, (c) => c)), `prints ${word}`);
    }
    assert.ok(!lines.some((l) => l.endsWith("…") && (from.startsWith(l.slice(0, 3)) || to.startsWith(l.slice(0, 3)))), "not cut");
  });
});

describe("loading and separation", () => {
  it("the airport list is loaded only when an airport field is used (never in a page's main bundle)", () => {
    const sources = ["src/lib/airports.ts", "src/components/itineraries/AirportInput.tsx", "src/components/itineraries/ItineraryEditor.tsx", "src/lib/itinerary-rules.ts", "src/lib/itinerary-pdf.ts"];
    for (const f of sources) assert.ok(!/^import [^;]*airport-data\.json/m.test(read(f)), `${f} imports the data statically`);
    assert.match(read("src/components/itineraries/AirportInput.tsx"), /import\("@\/lib\/airport-data\.json"\)/);
  });

  it("calls no external airport service", () => {
    for (const f of ["src/lib/airports.ts", "src/components/itineraries/AirportInput.tsx"]) {
      assert.ok(!/fetch\(|https?:\/\//.test(read(f)), f);
    }
  });
});
