// SAMPLE flight itinerary PDF (A4) for a Duffel TEST order, built server-side with pdf-lib (as the invoice
// PDF is). Flyvera branding: navy, sky blue, white and a touch of gold. Every page carries the banner and a
// diagonal watermark "SAMPLE — NOT VALID FOR TRAVEL" and the notice "Sandbox data only. No airline ticket
// has been issued." Only what sampleItinerary() found is printed; nothing is filled in.
import { degrees, PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { siteConfig } from "@/config/site";
import { NOT_PROVIDED, SAMPLE_BANNER, SAMPLE_NOTICE, type ItinerarySegment, type SampleItinerary } from "@/lib/sample-itinerary";

const NAVY = rgb(0.043, 0.122, 0.227); // #0b1f3a
const NAVY_700 = rgb(0.106, 0.227, 0.388); // #1b3a63
const NAVY_400 = rgb(0.325, 0.463, 0.671); // #5376ab
const NAVY_100 = rgb(0.839, 0.882, 0.941); // #d6e1f0
const NAVY_50 = rgb(0.933, 0.953, 0.98); // #eef3fa
const SKY = rgb(0.055, 0.647, 0.914); // #0ea5e9
const SKY_LIGHT = rgb(0.878, 0.949, 0.996); // #e0f2fe
const GOLD = rgb(0.788, 0.635, 0.153); // #c9a227
const GOLD_LIGHT = rgb(0.984, 0.965, 0.902); // #fbf6e6
const WHITE = rgb(1, 1, 1);

const W = 595.28; // A4
const H = 841.89;
const M = 40;
const HEADER = 92;
const BANNER = 30;
const FOOTER = 54;
// The Flyvera plane, the same shape as the app's logo (src/components/layout/Logo.tsx), on a 24×24 grid.
const PLANE =
  "M21.5 3.2c-.6-.6-1.9-.3-3.2.9l-3.6 3.5-9.2-2.1-1.6 1.6 7.4 4-3.4 3.4-2.6-.4-1.3 1.3 3.3 1.6 1.6 3.3 1.3-1.3-.4-2.6 3.4-3.4 4 7.4 1.6-1.6-2.1-9.2 3.5-3.6c1.2-1.3 1.5-2.6.9-3.2Z";

/** The standard PDF fonts cover Western European text: keep what they can show, simplify the rest. */
export function pdfSafe(text: string) {
  return Array.from(text.normalize("NFC"))
    .map((ch) => {
      if (/[ -~ -ÿ–—‘’“”•…]/.test(ch)) return ch;
      if (ch === "→") return ">";
      const base = ch.normalize("NFD")[0];
      return /[ -~]/.test(base) ? base : "?";
    })
    .join("");
}

const longDate = (d: string | null) =>
  d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : NOT_PROVIDED;
const money = (n: number, cur: string | null) => `${cur ?? ""} ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.trim();

/** The PDF, plus every line of text drawn on it (used by the tests to check content and labelling). */
export async function sampleItineraryPdf(it: SampleItinerary, generatedOn: string): Promise<{ bytes: Uint8Array; lines: string[] }> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${siteConfig.name} sample itinerary - ${SAMPLE_BANNER}`);
  pdf.setSubject(`${SAMPLE_BANNER}. ${SAMPLE_NOTICE}`);
  pdf.setKeywords(["SAMPLE", "TEST", "NOT VALID FOR TRAVEL", "Duffel test environment"]);
  pdf.setAuthor(siteConfig.name);
  pdf.setCreator(`${siteConfig.name} CRM`);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const italic = await pdf.embedFont(StandardFonts.HelveticaOblique);
  const lines: string[] = [];

  let page!: PDFPage;
  let y = 0;
  const text = (s: string, x: number, yy: number, size: number, f: PDFFont = font, color = NAVY, p: PDFPage = page) => {
    const t = pdfSafe(s);
    lines.push(t);
    p.drawText(t, { x, y: yy, size, font: f, color });
  };
  const width = (s: string, size: number, f: PDFFont = font) => f.widthOfTextAtSize(pdfSafe(s), size);
  const right = (s: string, xRight: number, yy: number, size: number, f: PDFFont = font, color = NAVY) => text(s, xRight - width(s, size, f), yy, size, f, color);
  const center = (s: string, xc: number, yy: number, size: number, f: PDFFont = font, color = NAVY) => text(s, xc - width(s, size, f) / 2, yy, size, f, color);
  /** Shortens to fit a width, ending with "…" when cut. */
  const fit = (s: string, max: number, size: number, f: PDFFont = font) => {
    let t = pdfSafe(s);
    if (f.widthOfTextAtSize(t, size) <= max) return t;
    while (t.length > 1 && f.widthOfTextAtSize(`${t}…`, size) > max) t = t.slice(0, -1);
    return `${t.trimEnd()}…`;
  };
  const spaced = (s: string, x: number, yy: number, size: number, f: PDFFont, color: ReturnType<typeof rgb>, gap: number) => {
    lines.push(s);
    let cx = x;
    for (const ch of pdfSafe(s)) {
      page.drawText(ch, { x: cx, y: yy, size, font: f, color });
      cx += f.widthOfTextAtSize(ch, size) + gap;
    }
  };
  const logo = (x: number, top: number, size: number, p: PDFPage) => {
    p.drawSvgPath(`M8 0H${size - 8}Q${size} 0 ${size} 8V${size - 8}Q${size} ${size} ${size - 8} ${size}H8Q0 ${size} 0 ${size - 8}V8Q0 0 8 0Z`, { x, y: top, color: SKY });
    p.drawSvgPath(PLANE, { x: x + size * 0.21, y: top - size * 0.21, scale: (size * 0.58) / 24, color: WHITE });
    p.drawCircle({ x: x + size - 1, y: top - 1, size: 4.5, color: GOLD, borderColor: NAVY, borderWidth: 1.5 });
  };

  /** A new page: header, sample banner. Watermark and footer are added once all pages exist. */
  const newPage = () => {
    page = pdf.addPage([W, H]);
    page.drawRectangle({ x: 0, y: H - HEADER, width: W, height: HEADER, color: NAVY });
    page.drawRectangle({ x: 0, y: H - HEADER, width: W, height: 3, color: SKY });
    logo(M, H - 26, 38, page);
    spaced(siteConfig.name.toUpperCase(), M + 50, H - 46, 18, bold, WHITE, 2.4);
    text(siteConfig.tagline, M + 50, H - 60, 8, font, GOLD);
    right("SAMPLE FLIGHT ITINERARY", W - M, H - 44, 15, bold, WHITE);
    right(`Duffel test environment · Generated ${longDate(generatedOn)}`, W - M, H - 60, 8, font, SKY_LIGHT);
    page.drawRectangle({ x: 0, y: H - HEADER - BANNER, width: W, height: BANNER, color: GOLD_LIGHT });
    page.drawRectangle({ x: 0, y: H - HEADER - BANNER, width: W, height: 1.2, color: GOLD });
    text(SAMPLE_BANNER, M, H - HEADER - 19, 11, bold, NAVY);
    right(SAMPLE_NOTICE, W - M, H - HEADER - 19, 8.5, bold, NAVY_700);
    y = H - HEADER - BANNER - 24;
  };
  const need = (h: number) => {
    if (y - h < FOOTER + 16) newPage();
  };
  const heading = (s: string) => {
    need(30);
    page.drawRectangle({ x: M, y: y - 2, width: 3, height: 12, color: SKY });
    text(s.toUpperCase(), M + 9, y, 9.5, bold, NAVY);
    y -= 18;
  };
  /** Labelled boxes in a row: label in small capitals, value in bold. */
  const boxes = (items: { label: string; value: string; w: number }[]) => {
    need(46);
    let x = M;
    for (const b of items) {
      page.drawRectangle({ x, y: y - 30, width: b.w - 6, height: 40, color: NAVY_50, borderColor: NAVY_100, borderWidth: 0.6 });
      text(b.label.toUpperCase(), x + 8, y - 2, 6.8, bold, NAVY_400);
      text(fit(b.value, b.w - 22, 10.5, bold), x + 8, y - 19, 10.5, bold, NAVY);
      x += b.w;
    }
    y -= 48;
  };

  newPage();

  // ── References ──
  const inner = W - 2 * M + 6;
  boxes([
    { label: "Test order reference", value: it.testOrderReference, w: inner * 0.46 },
    { label: "Order", value: `${it.orderType} · ${it.status} (test)`, w: inner * 0.27 },
    { label: "Created in CRM", value: longDate(it.createdAt.slice(0, 10)), w: inner * 0.27 },
  ]);
  boxes([
    { label: "Airline", value: it.airline ?? NOT_PROVIDED, w: inner * 0.46 },
    { label: "Supplier", value: it.supplier, w: inner * 0.54 },
  ]);
  need(14);
  text("The test order reference identifies this order in Duffel's test environment. It is not a PNR, an airline booking reference or a ticket.", M, y, 7.5, italic, NAVY_400);
  y -= 22;

  // ── Passengers: types only ──
  heading("Passengers");
  if (it.passengers.length) {
    it.passengers.forEach((p, i) => {
      need(14);
      text(`${i + 1}.  ${p}`, M + 9, y, 10, bold, NAVY);
      y -= 14;
    });
  } else {
    text(NOT_PROVIDED, M + 9, y, 10, font, NAVY_400);
    y -= 14;
  }
  need(14);
  text("Passenger names are not kept in the CRM: this sample was created with fictional test passengers.", M + 9, y, 8, italic, NAVY_400);
  y -= 24;

  // ── Flights ──
  const segmentCard = (g: ItinerarySegment) => {
    const cardH = 132 + Math.max(0, g.baggage.length - 1) * 10;
    need(cardH + 10);
    const top = y;
    const x0 = M;
    const w = W - 2 * M;
    page.drawRectangle({ x: x0, y: top - cardH, width: w, height: cardH, color: WHITE, borderColor: NAVY_100, borderWidth: 0.8 });
    page.drawRectangle({ x: x0, y: top - cardH, width: 4, height: cardH, color: SKY });
    // Carrier and flight number
    const flight = [g.carrierCode, g.flightNumber].filter(Boolean).join(" ") || NOT_PROVIDED;
    text(flight, x0 + 16, top - 20, 13, bold, NAVY);
    text(g.carrierName ?? "", x0 + 16 + width(flight, 13, bold) + 8, top - 20, 9.5, font, NAVY_400);
    if (g.cabin) {
      const label = `Cabin: ${g.cabin}`;
      const bw = width(label, 8, bold) + 14;
      page.drawRectangle({ x: x0 + w - 14 - bw, y: top - 24, width: bw, height: 15, color: SKY_LIGHT });
      text(label, x0 + w - 14 - bw + 7, top - 19.5, 8, bold, NAVY_700);
    }
    // Departure (left) → arrival (right)
    const colL = x0 + 16;
    const colR = x0 + w - 16;
    const timeY = top - 54;
    text(g.departTime ?? "--:--", colL, timeY, 24, bold, NAVY);
    right(g.arriveTime ?? "--:--", colR, timeY, 24, bold, NAVY);
    text(g.from.code ?? "---", colL, timeY - 18, 13, bold, SKY);
    right(g.to.code ?? "---", colR, timeY - 18, 13, bold, SKY);
    const nameW = 170;
    const fromName = [g.from.name, g.from.terminal ? `Terminal ${g.from.terminal}` : null].filter(Boolean).join(" · ");
    const toName = [g.to.name, g.to.terminal ? `Terminal ${g.to.terminal}` : null].filter(Boolean).join(" · ");
    text(fit(fromName || NOT_PROVIDED, nameW, 7.8), colL, timeY - 31, 7.8, font, NAVY_400);
    right(fit(toName || NOT_PROVIDED, nameW, 7.8), colR, timeY - 31, 7.8, font, NAVY_400);
    text(longDate(g.departDate), colL, timeY - 43, 8.5, bold, NAVY_700);
    right(longDate(g.arriveDate), colR, timeY - 43, 8.5, bold, NAVY_700);
    // The route line with the plane in the middle
    const lx1 = colL + 120;
    const lx2 = colR - 120;
    const ly = timeY + 7;
    page.drawLine({ start: { x: lx1, y: ly }, end: { x: lx2, y: ly }, thickness: 1, color: NAVY_100, dashArray: [3, 3] });
    page.drawCircle({ x: lx1, y: ly, size: 2.5, color: SKY });
    page.drawCircle({ x: lx2, y: ly, size: 2.5, color: SKY });
    const mid = (lx1 + lx2) / 2;
    page.drawCircle({ x: mid, y: ly, size: 11, color: WHITE, borderColor: NAVY_100, borderWidth: 0.8 });
    page.drawSvgPath(PLANE, { x: mid - 7, y: ly + 7, scale: 14 / 24, color: SKY });
    center(g.duration ? `Duration ${g.duration}` : "Duration not provided", mid, ly - 22, 8, bold, NAVY_700);
    center("Local times", mid, ly - 32, 7, font, NAVY_400);
    // Details strip
    const stripH = 26 + Math.max(0, g.baggage.length - 1) * 10;
    page.drawRectangle({ x: x0 + 4, y: top - cardH, width: w - 4, height: stripH, color: NAVY_50 });
    const details = [g.aircraft ? `Aircraft: ${g.aircraft}` : null, g.operatingCarrier ? `Operated by ${g.operatingCarrier}` : null].filter(Boolean).join("   ·   ");
    let sy = top - cardH + stripH - 11;
    text(fit(details || "Aircraft: not provided by the supplier", w - 40, 7.8), colL, sy, 7.8, font, NAVY_700);
    sy -= 10;
    const bags = g.baggage.length ? g.baggage : [NOT_PROVIDED];
    bags.forEach((b, k) => {
      text(fit(`${k === 0 ? "Baggage (as stated by the supplier): " : ""}${b}`, w - 40, 7.8), k === 0 ? colL : colL + 138, sy, 7.8, k === 0 ? bold : font, NAVY_700);
      sy -= 10;
    });
    y = top - cardH - 12;
  };

  for (const s of it.slices) {
    heading(`${s.label}  ·  ${s.from ?? "---"} > ${s.to ?? "---"}${s.duration ? `  ·  ${s.duration}` : ""}${s.fareBrand ? `  ·  Fare: ${s.fareBrand}` : ""}`);
    for (const g of s.segments) segmentCard(g);
    y -= 4;
  }

  // ── Fare summary ──
  heading("Fare summary (sandbox amounts)");
  const rowW = W - 2 * M;
  const row = (label: string, value: string, opts: { strong?: boolean; small?: boolean } = {}) => {
    need(18);
    const size = opts.small ? 8 : 10;
    text(label, M + (opts.small ? 22 : 9), y, size, opts.strong ? bold : font, opts.small ? NAVY_400 : NAVY);
    right(value, M + rowW - 9, y, size, opts.strong ? bold : font, opts.small ? NAVY_400 : NAVY);
    y -= opts.small ? 12 : 16;
  };
  if (it.fare.base !== null && it.fare.tax !== null) {
    row("Base fare", money(it.fare.base, it.fare.currency));
    row("Taxes, fees and charges", money(it.fare.tax, it.fare.currency));
    for (const t of it.fare.taxLines.slice(0, 8)) row(fit(t.label, 300, 8), money(t.amount, it.fare.currency), { small: true });
  } else {
    row("Fare and tax breakdown", NOT_PROVIDED);
  }
  need(30);
  page.drawRectangle({ x: M, y: y - 9, width: rowW, height: 26, color: NAVY });
  text("Total (test amount)", M + 12, y, 11, bold, WHITE);
  right(it.fare.total !== null ? money(it.fare.total, it.fare.currency) : NOT_PROVIDED, M + rowW - 12, y, 12, bold, GOLD);
  y -= 30;
  need(14);
  text("Amounts come from Duffel's test environment. This is not a fare quote, receipt or invoice, and nothing was charged.", M + 9, y, 7.5, italic, NAVY_400);
  y -= 22;

  heading("Fare conditions (as stated by the supplier)");
  for (const c of it.conditions) row(c.label, c.value);

  // ── Watermark and footer on every page ──
  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    for (const wy of [H * 0.62, H * 0.27]) {
      const size = 40;
      const t = pdfSafe(SAMPLE_BANNER);
      const tw = bold.widthOfTextAtSize(t, size);
      p.drawText(t, { x: W / 2 - (tw / 2) * Math.cos(Math.PI / 6), y: wy - (tw / 2) * Math.sin(Math.PI / 6), size, font: bold, color: NAVY, opacity: 0.07, rotate: degrees(30) });
    }
    lines.push(SAMPLE_BANNER);
    p.drawLine({ start: { x: M, y: FOOTER }, end: { x: W - M, y: FOOTER }, thickness: 0.8, color: GOLD });
    text(`${SAMPLE_BANNER}  ·  ${SAMPLE_NOTICE}`, M, FOOTER - 14, 8, bold, NAVY, p);
    text(`Generated by ${siteConfig.name} CRM from a Duffel TEST order. Not a ticket, booking confirmation, PNR, receipt or invoice.`, M, FOOTER - 26, 7, font, NAVY_400, p);
    const pg = `Page ${i + 1} of ${pages.length}`;
    p.drawText(pg, { x: W - M - font.widthOfTextAtSize(pg, 7.5), y: FOOTER - 14, size: 7.5, font, color: NAVY_400 });
  });

  return { bytes: await pdf.save(), lines };
}
