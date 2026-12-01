// Flyvera-branded itinerary PDF (A4) for a manual itinerary, built server-side with pdf-lib like the other
// CRM PDFs. Only what the agent entered is printed; anything left empty reads "Not provided". A Proposed
// itinerary carries the banner and a faint diagonal watermark "PROPOSED — NOT CONFIRMED" on every page.
// Every page says it is not an e-ticket, booking confirmation, receipt or invoice.
import { PDFDocument, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { siteConfig } from "@/config/site";
import { A4, BRAND, drawLogo, drawWatermark, PLANE, pdfSafe } from "@/lib/pdf-brand";
import {
  itineraryDate,
  NOT_A_TICKET,
  NOT_PROVIDED,
  PROPOSED_LABEL,
  PROPOSED_NOTICE,
  priceHeading,
  priceLabel,
  routeSummary,
  stopsLabel,
  type ItinerarySegment,
  type ManualItinerary,
} from "@/lib/itinerary-rules";

const { NAVY, NAVY_700, NAVY_400, NAVY_100, NAVY_50, SKY, SKY_LIGHT, GOLD, GOLD_LIGHT, WHITE } = BRAND;
const { W, H } = A4;
const M = 40;
const HEADER = 92;
const BANNER = 30;
const FOOTER = 54;

export type ItineraryPdfInput = Pick<
  ManualItinerary,
  | "code"
  | "status"
  | "journeyType"
  | "passengerName"
  | "passengerEmail"
  | "passengerPhone"
  | "airlineReference"
  | "segments"
  | "notes"
  | "contactEmail"
  | "ticketPrice"
  | "priceCurrency"
>;

/** The PDF, plus every line of text drawn on it (used by the tests to check content and labelling). */
export async function itineraryPdf(it: ItineraryPdfInput, generatedOn: string): Promise<{ bytes: Uint8Array; lines: string[] }> {
  const proposed = it.status !== "Confirmed";
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${siteConfig.name} itinerary ${it.code}${proposed ? ` - ${PROPOSED_LABEL}` : ""}`);
  pdf.setSubject(proposed ? `${PROPOSED_LABEL}. ${PROPOSED_NOTICE}` : `Itinerary ${it.code}`);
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
  /** Splits text into lines that fit a width (for notes). */
  const wrap = (s: string, max: number, size: number, f: PDFFont = font) => {
    const out: string[] = [];
    for (const para of pdfSafe(s).split(/\r?\n/)) {
      let line = "";
      for (const word of para.split(/\s+/).filter(Boolean)) {
        const next = line ? `${line} ${word}` : word;
        if (f.widthOfTextAtSize(next, size) <= max) line = next;
        else {
          if (line) out.push(line);
          line = f.widthOfTextAtSize(word, size) <= max ? word : fit(word, max, size, f);
        }
      }
      out.push(line);
    }
    return out;
  };
  const spaced = (s: string, x: number, yy: number, size: number, f: PDFFont, color: typeof NAVY, gap: number) => {
    lines.push(s);
    let cx = x;
    for (const ch of pdfSafe(s)) {
      page.drawText(ch, { x: cx, y: yy, size, font: f, color });
      cx += f.widthOfTextAtSize(ch, size) + gap;
    }
  };

  /** A new page: header and status banner. Watermark and footer are added once all pages exist. */
  const newPage = () => {
    page = pdf.addPage([W, H]);
    page.drawRectangle({ x: 0, y: H - HEADER, width: W, height: HEADER, color: NAVY });
    page.drawRectangle({ x: 0, y: H - HEADER, width: W, height: 3, color: SKY });
    drawLogo(page, M, H - 26, 38);
    spaced(siteConfig.name.toUpperCase(), M + 50, H - 46, 18, bold, WHITE, 2.4);
    text(siteConfig.tagline, M + 50, H - 60, 8, font, GOLD);
    right("FLIGHT ITINERARY", W - M, H - 44, 15, bold, WHITE);
    right(`${it.code} · Generated ${itineraryDate(generatedOn)}`, W - M, H - 60, 8, font, SKY_LIGHT);
    page.drawRectangle({ x: 0, y: H - HEADER - BANNER, width: W, height: BANNER, color: proposed ? GOLD_LIGHT : SKY_LIGHT });
    page.drawRectangle({ x: 0, y: H - HEADER - BANNER, width: W, height: 1.2, color: proposed ? GOLD : SKY });
    if (proposed) {
      text(PROPOSED_LABEL, M, H - HEADER - 19, 11, bold, NAVY);
      right(PROPOSED_NOTICE, W - M, H - HEADER - 19, 8, bold, NAVY_700);
    } else {
      text("CONFIRMED", M, H - HEADER - 19, 11, bold, NAVY);
      right(`Airline booking reference ${it.airlineReference ?? NOT_PROVIDED}`, W - M, H - HEADER - 19, 9, bold, NAVY_700);
    }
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
  const inner = W - 2 * M + 6;

  // ── Passenger and trip ──
  heading("Passenger");
  boxes([
    { label: "Passenger name", value: it.passengerName, w: inner * 0.6 },
    { label: "Phone", value: it.passengerPhone ?? NOT_PROVIDED, w: inner * 0.4 },
  ]);
  // Email on its own row, so a long address isn't cut.
  boxes([{ label: "Email", value: it.passengerEmail ?? NOT_PROVIDED, w: inner }]);
  heading("Trip");
  boxes([
    { label: "Itinerary reference", value: it.code, w: inner * 0.22 },
    { label: "Journey", value: it.journeyType, w: inner * 0.2 },
    { label: "Status", value: proposed ? "Proposed" : "Confirmed", w: inner * 0.2 },
    { label: "Airline booking reference", value: it.airlineReference ?? (proposed ? "Not yet issued" : NOT_PROVIDED), w: inner * 0.38 },
  ]);
  // Price and contact email: printed only when entered (itineraries saved before them have neither).
  const price = priceLabel(it.ticketPrice, it.priceCurrency);
  const contact = it.contactEmail || null;
  if (price || contact) {
    boxes([
      ...(price ? [{ label: priceHeading(it.status), value: price, w: inner * 0.4 }] : []),
      ...(contact ? [{ label: "Contact email", value: contact, w: price ? inner * 0.6 : inner }] : []),
    ]);
  }
  need(14);
  text(fit(`Route: ${routeSummary(it.segments) || NOT_PROVIDED}`, W - 2 * M, 9, bold), M, y, 9, bold, NAVY_700);
  y -= 13;
  need(14);
  text(`The itinerary reference ${it.code} is ${siteConfig.name}'s own number. It is not an airline booking reference or a ticket number.`, M, y, 7.5, italic, NAVY_400);
  y -= 22;

  // ── Flights ──
  heading(`Flights (${it.segments.length})`);
  // Airports picked from the list read "DXB – Dubai International Airport, United Arab Emirates": up to two
  // lines each side, between the card edge and the route line in the middle.
  const PLACE_SIZE = 10;
  const PLACE_LINE = 12;
  const PLACE_W = 205;
  const placeLines = (s: string) => {
    const ls = wrap(s || NOT_PROVIDED, PLACE_W, PLACE_SIZE, bold);
    return ls.length <= 2 ? ls : [ls[0], fit(ls.slice(1).join(" "), PLACE_W, PLACE_SIZE, bold)];
  };
  const segmentCard = (g: ItinerarySegment, n: number) => {
    const fromLines = placeLines(g.from);
    const toLines = placeLines(g.to);
    const extra = (Math.max(fromLines.length, toLines.length) - 1) * PLACE_LINE;
    const cardH = 128 + extra;
    need(cardH + 10);
    const top = y;
    const x0 = M;
    const w = W - 2 * M;
    page.drawRectangle({ x: x0, y: top - cardH, width: w, height: cardH, color: WHITE, borderColor: NAVY_100, borderWidth: 0.8 });
    page.drawRectangle({ x: x0, y: top - cardH, width: 4, height: cardH, color: SKY });
    // Flight n · flight number · airline
    const label = `Flight ${n}`;
    text(label, x0 + 16, top - 20, 8, bold, NAVY_400);
    const flight = g.flightNumber || NOT_PROVIDED;
    const fx = x0 + 16 + width(label, 8, bold) + 10;
    text(flight, fx, top - 20, 13, bold, NAVY);
    text(fit(g.airline || NOT_PROVIDED, w - (fx - x0) - width(flight, 13, bold) - 130, 9.5), fx + width(flight, 13, bold) + 8, top - 20, 9.5, font, NAVY_400);
    const stops = stopsLabel(g.stops);
    const sl = g.stops === null ? "Stops: not provided" : stops;
    const bw = width(sl, 8, bold) + 14;
    page.drawRectangle({ x: x0 + w - 14 - bw, y: top - 24, width: bw, height: 15, color: SKY_LIGHT });
    text(sl, x0 + w - 14 - bw + 7, top - 19.5, 8, bold, NAVY_700);
    // Departure (left) → arrival (right)
    const colL = x0 + 16;
    const colR = x0 + w - 16;
    const timeY = top - 54;
    text(g.departTime ?? "--:--", colL, timeY, 22, bold, NAVY);
    right(g.arriveTime ?? "--:--", colR, timeY, 22, bold, NAVY);
    fromLines.forEach((l, k) => text(l, colL, timeY - 17 - k * PLACE_LINE, PLACE_SIZE, bold, SKY));
    toLines.forEach((l, k) => right(l, colR, timeY - 17 - k * PLACE_LINE, PLACE_SIZE, bold, SKY));
    text(`Departs ${itineraryDate(g.departDate)}`, colL, timeY - 30 - extra, 8.5, bold, NAVY_700);
    right(`Arrives ${itineraryDate(g.arriveDate)}`, colR, timeY - 30 - extra, 8.5, bold, NAVY_700);
    if (!g.departTime) text("Departure time not provided", colL, timeY - 41 - extra, 7, font, NAVY_400);
    if (!g.arriveTime) right("Arrival time not provided", colR, timeY - 41 - extra, 7, font, NAVY_400);
    // The route line with the plane in the middle
    const lx1 = colL + 190;
    const lx2 = colR - 190;
    const ly = timeY + 7;
    page.drawLine({ start: { x: lx1, y: ly }, end: { x: lx2, y: ly }, thickness: 1, color: NAVY_100, dashArray: [3, 3] });
    page.drawCircle({ x: lx1, y: ly, size: 2.5, color: SKY });
    page.drawCircle({ x: lx2, y: ly, size: 2.5, color: SKY });
    const mid = (lx1 + lx2) / 2;
    page.drawCircle({ x: mid, y: ly, size: 11, color: WHITE, borderColor: NAVY_100, borderWidth: 0.8 });
    page.drawSvgPath(PLANE, { x: mid - 7, y: ly + 7, scale: 14 / 24, color: SKY });
    center("Local times", mid, ly - 22, 7, font, NAVY_400);
    // Baggage strip
    page.drawRectangle({ x: x0 + 4, y: top - cardH, width: w - 4, height: 22, color: NAVY_50 });
    text(fit(`Cabin: ${g.cabin ?? NOT_PROVIDED}   ·   Baggage: ${g.baggage ?? NOT_PROVIDED}`, w - 40, 8, bold), colL, top - cardH + 8, 8, bold, NAVY_700);
    y = top - cardH - 12;
  };
  it.segments.forEach((g, i) => segmentCard(g, i + 1));
  y -= 8;

  // ── Notes ──
  if (it.notes) {
    heading("Notes");
    for (const l of wrap(it.notes, W - 2 * M - 18, 9)) {
      need(13);
      text(l, M + 9, y, 9, font, NAVY);
      y -= 13;
    }
    y -= 8;
  }

  need(28);
  text("Times are local to each airport. Check flight times and baggage allowance with the airline before travelling.", M, y, 8, italic, NAVY_400);
  y -= 12;
  if (proposed) text("This is a proposal: no seats are reserved and nothing has been booked or confirmed by the airline.", M, y, 8, italic, NAVY_400);

  // ── Watermark (Proposed) and footer on every page ──
  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    if (proposed) {
      drawWatermark(p, bold, PROPOSED_LABEL);
      lines.push(PROPOSED_LABEL);
    }
    p.drawLine({ start: { x: M, y: FOOTER }, end: { x: W - M, y: FOOTER }, thickness: 0.8, color: GOLD });
    text(proposed ? `${PROPOSED_LABEL}  ·  ${it.code}` : `Itinerary ${it.code}  ·  Airline booking reference ${it.airlineReference ?? NOT_PROVIDED}`, M, FOOTER - 14, 8, bold, NAVY, p);
    text(`${NOT_A_TICKET} Prepared by ${siteConfig.name}.`, M, FOOTER - 26, 7, font, NAVY_400, p);
    const pg = `Page ${i + 1} of ${pages.length}`;
    p.drawText(pg, { x: W - M - font.widthOfTextAtSize(pg, 7.5), y: FOOTER - 14, size: 7.5, font, color: NAVY_400 });
  });

  return { bytes: await pdf.save(), lines };
}
