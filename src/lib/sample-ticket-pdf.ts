// SAMPLE electronic ticket PDF (A4): a DEMONSTRATION document in Flyvera branding, built with pdf-lib like the
// invoice and SAMPLE itinerary PDFs. Every page carries the "SAMPLE — NOT VALID FOR TRAVEL" banner, the
// diagonal watermark and the disclaimer "Demonstration document only. No airline ticket has been issued."
// No barcode or QR code is drawn, so nothing on it looks scannable. Only sampleTicket()'s data is printed.
import { PDFDocument, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { siteConfig } from "@/config/site";
import { A4, BRAND, drawLogo, drawWatermark, longDate as brandDate, money, pdfSafe } from "@/lib/pdf-brand";
import { NOT_PROVIDED, SAMPLE_BANNER } from "@/lib/sample-itinerary";
import { SAMPLE_TICKET_DISCLAIMER, type SampleTicket } from "@/lib/sample-ticket";

const { NAVY, NAVY_700, NAVY_400, NAVY_100, NAVY_50, SKY, SKY_LIGHT, GOLD, GOLD_LIGHT, WHITE } = BRAND;
const { W, H } = A4;
const M = 40;
const HEADER = 92;
const BANNER = 30;
const FOOTER = 54;
const longDate = (d: string | null) => brandDate(d, NOT_PROVIDED);

/** The PDF, plus every line of text drawn on it (used by the tests to check content and labelling). */
export async function sampleTicketPdf(t: SampleTicket, generatedOn: string): Promise<{ bytes: Uint8Array; lines: string[] }> {
  const it = t.itinerary;
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${siteConfig.name} SAMPLE e-ticket - ${SAMPLE_BANNER}`);
  pdf.setSubject(`${SAMPLE_BANNER}. ${SAMPLE_TICKET_DISCLAIMER}`);
  pdf.setKeywords(["SAMPLE", "DEMONSTRATION", "NOT VALID FOR TRAVEL", "No airline ticket has been issued"]);
  pdf.setAuthor(siteConfig.name);
  pdf.setCreator(`${siteConfig.name} CRM`);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const italic = await pdf.embedFont(StandardFonts.HelveticaOblique);
  const lines: string[] = [];

  let page!: PDFPage;
  let y = 0;
  const text = (s: string, x: number, yy: number, size: number, f: PDFFont = font, color = NAVY, p: PDFPage = page) => {
    const v = pdfSafe(s);
    lines.push(v);
    p.drawText(v, { x, y: yy, size, font: f, color });
  };
  const width = (s: string, size: number, f: PDFFont = font) => f.widthOfTextAtSize(pdfSafe(s), size);
  const right = (s: string, xRight: number, yy: number, size: number, f: PDFFont = font, color = NAVY) => text(s, xRight - width(s, size, f), yy, size, f, color);
  const fit = (s: string, max: number, size: number, f: PDFFont = font) => {
    let v = pdfSafe(s);
    if (f.widthOfTextAtSize(v, size) <= max) return v;
    while (v.length > 1 && f.widthOfTextAtSize(`${v}…`, size) > max) v = v.slice(0, -1);
    return `${v.trimEnd()}…`;
  };
  const spaced = (s: string, x: number, yy: number, size: number, f: PDFFont, color: typeof NAVY, gap: number) => {
    lines.push(s);
    let cx = x;
    for (const ch of pdfSafe(s)) {
      page.drawText(ch, { x: cx, y: yy, size, font: f, color });
      cx += f.widthOfTextAtSize(ch, size) + gap;
    }
  };

  const newPage = () => {
    page = pdf.addPage([W, H]);
    page.drawRectangle({ x: 0, y: H - HEADER, width: W, height: HEADER, color: NAVY });
    page.drawRectangle({ x: 0, y: H - HEADER, width: W, height: 3, color: SKY });
    drawLogo(page, M, H - 26, 38);
    spaced(siteConfig.name.toUpperCase(), M + 50, H - 46, 18, bold, WHITE, 2.4);
    text(siteConfig.tagline, M + 50, H - 60, 8, font, GOLD);
    right("ELECTRONIC TICKET — SAMPLE", W - M, H - 44, 15, bold, WHITE);
    right(`Demonstration document · Generated ${longDate(generatedOn)}`, W - M, H - 60, 8, font, SKY_LIGHT);
    page.drawRectangle({ x: 0, y: H - HEADER - BANNER, width: W, height: BANNER, color: GOLD_LIGHT });
    page.drawRectangle({ x: 0, y: H - HEADER - BANNER, width: W, height: 1.2, color: GOLD });
    text(SAMPLE_BANNER, M, H - HEADER - 19, 11, bold, NAVY);
    right(SAMPLE_TICKET_DISCLAIMER, W - M, H - HEADER - 19, 8.5, bold, NAVY_700);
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
  const boxes = (items: { label: string; value: string; w: number; mono?: boolean }[]) => {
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
  /** A table: navy header row, light alternate rows; widths add up to the text width. */
  const table = (cols: { label: string; w: number }[], rows: string[][], sub?: (i: number) => string | null) => {
    const draw = (cells: string[], header: boolean, shade: boolean, subline: string | null) => {
      const h = header ? 18 : subline ? 28 : 18;
      need(h + 2);
      if (header) page.drawRectangle({ x: M, y: y - h + 12, width: W - 2 * M, height: h, color: NAVY });
      else if (shade) page.drawRectangle({ x: M, y: y - h + 12, width: W - 2 * M, height: h, color: NAVY_50 });
      let x = M + 6;
      cells.forEach((c, k) => {
        text(fit(c, cols[k].w - 8, header ? 7 : 8.6, bold), x, y, header ? 7 : 8.6, header ? bold : k === cells.length - 1 ? bold : font, header ? WHITE : NAVY);
        x += cols[k].w;
      });
      if (subline) text(fit(subline, W - 2 * M - 12, 7.2, italic), M + 6, y - 11, 7.2, italic, NAVY_400);
      y -= h + 2;
    };
    draw(cols.map((c) => c.label), true, false, null);
    rows.forEach((r, i) => draw(r, false, i % 2 === 1, sub ? sub(i) : null));
    y -= 8;
  };

  newPage();

  // ── References ──
  const inner = W - 2 * M + 6;
  boxes([
    { label: "Sample reference", value: t.reference, w: inner * 0.34 },
    { label: "Airline", value: it.airline ?? NOT_PROVIDED, w: inner * 0.36 },
    { label: "Generated", value: longDate(generatedOn), w: inner * 0.3 },
  ]);
  need(24);
  text("The SAMPLE reference and SAMPLE ticket numbers are generated for this demonstration. They are not a PNR, an airline booking", M, y, 7.5, italic, NAVY_400);
  text(`reference or ticket numbers. Flight details come from Duffel's test environment (test order ${t.sourceOrderReference}).`, M, y - 10, 7.5, italic, NAVY_400);
  y -= 26;

  // ── Passengers: fixed fictional names ──
  heading("Passengers (fictional)");
  table(
    [
      { label: "PASSENGER (FICTIONAL)", w: 210 },
      { label: "TYPE", w: 120 },
      { label: "SAMPLE TICKET NUMBER", w: W - 2 * M - 330 },
    ],
    t.passengers.map((p) => [p.name, p.type, p.ticketNumber]),
  );

  // ── Flight coupons ──
  heading("Flight coupons");
  const segments = it.slices.flatMap((s) => s.segments.map((g) => ({ s, g })));
  table(
    [
      { label: "CPN", w: 28 },
      { label: "FLIGHT", w: 58 },
      { label: "DATE", w: 84 },
      { label: "FROM", w: 44 },
      { label: "TO", w: 44 },
      { label: "DEP", w: 40 },
      { label: "ARR", w: 40 },
      { label: "CABIN", w: 82 },
      { label: "STATUS", w: W - 2 * M - 420 },
    ],
    segments.map(({ g }, i) => [
      String(i + 1),
      [g.carrierCode, g.flightNumber].filter(Boolean).join(" ") || "-",
      longDate(g.departDate),
      g.from.code ?? "-",
      g.to.code ?? "-",
      g.departTime ?? "--:--",
      g.arriveTime ?? "--:--",
      g.cabin ?? "-",
      "SAMPLE",
    ]),
    (i) => {
      const { s, g } = segments[i];
      return [
        [g.from.name, g.from.terminal ? `T${g.from.terminal}` : null].filter(Boolean).join(" ") || null,
        [g.to.name, g.to.terminal ? `T${g.to.terminal}` : null].filter(Boolean).join(" ") || null,
        g.duration ? `Duration ${g.duration}` : null,
        g.aircraft,
        g.operatingCarrier ? `Operated by ${g.operatingCarrier}` : null,
        s.fareBrand ? `Fare ${s.fareBrand}` : null,
      ]
        .filter(Boolean)
        .join("  ·  ");
    },
  );
  need(12);
  text("Times are local airport times, as given by the supplier. Status SAMPLE: these coupons are not valid for travel or check-in.", M, y, 7.5, italic, NAVY_400);
  y -= 20;

  // ── Baggage ──
  heading("Baggage (as stated by the supplier)");
  for (const { g } of segments) {
    need(14);
    const flight = [g.carrierCode, g.flightNumber].filter(Boolean).join(" ") || "Flight";
    text(`${flight}  ${g.from.code ?? "-"}-${g.to.code ?? "-"}:`, M + 9, y, 8.6, bold, NAVY);
    text(fit(g.baggage.length ? g.baggage.join("; ") : NOT_PROVIDED, W - 2 * M - 140, 8.6), M + 130, y, 8.6, font, NAVY_700);
    y -= 14;
  }
  y -= 8;

  // ── Fare ──
  heading("Fare (sandbox amounts)");
  const rowW = W - 2 * M;
  const row = (label: string, value: string, small = false) => {
    need(16);
    const size = small ? 8 : 10;
    text(label, M + (small ? 22 : 9), y, size, font, small ? NAVY_400 : NAVY);
    right(value, M + rowW - 9, y, size, font, small ? NAVY_400 : NAVY);
    y -= small ? 12 : 16;
  };
  if (it.fare.base !== null && it.fare.tax !== null) {
    row("Base fare", money(it.fare.base, it.fare.currency));
    row("Taxes, fees and charges", money(it.fare.tax, it.fare.currency));
    for (const x of it.fare.taxLines.slice(0, 8)) row(fit(x.label, 300, 8), money(x.amount, it.fare.currency), true);
  } else row("Fare and tax breakdown", NOT_PROVIDED);
  need(30);
  page.drawRectangle({ x: M, y: y - 9, width: rowW, height: 26, color: NAVY });
  text("Total (sample)", M + 12, y, 11, bold, WHITE);
  right(it.fare.total !== null ? money(it.fare.total, it.fare.currency) : NOT_PROVIDED, M + rowW - 12, y, 12, bold, GOLD);
  y -= 30;
  need(12);
  text("Nothing was charged. Amounts come from Duffel's test environment and are not a fare quote, receipt or invoice.", M + 9, y, 7.5, italic, NAVY_400);
  y -= 22;

  heading("Fare conditions (as stated by the supplier)");
  for (const c of it.conditions) row(c.label, c.value);
  y -= 6;

  // ── Disclaimer ──
  need(66);
  page.drawRectangle({ x: M, y: y - 48, width: rowW, height: 62, color: GOLD_LIGHT, borderColor: GOLD, borderWidth: 1 });
  text(SAMPLE_TICKET_DISCLAIMER, M + 12, y - 2, 11, bold, NAVY);
  text("This is not an airline ticket, e-ticket receipt, boarding pass, PNR, receipt or invoice, and can't be used for travel or check-in.", M + 12, y - 18, 7.8, font, NAVY_700);
  text("Passenger names are fictional. Flight details come from Duffel's test environment (sandbox data).", M + 12, y - 30, 7.8, font, NAVY_700);
  y -= 66;

  // ── Watermark and footer on every page ──
  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    drawWatermark(p, bold, SAMPLE_BANNER);
    lines.push(SAMPLE_BANNER);
    p.drawLine({ start: { x: M, y: FOOTER }, end: { x: W - M, y: FOOTER }, thickness: 0.8, color: GOLD });
    text(`${SAMPLE_BANNER}  ·  ${SAMPLE_TICKET_DISCLAIMER}`, M, FOOTER - 14, 8, bold, NAVY, p);
    text(`Generated by ${siteConfig.name} CRM for demonstration. SAMPLE reference and ticket numbers are not real.`, M, FOOTER - 26, 7, font, NAVY_400, p);
    const pg = `Page ${i + 1} of ${pages.length}`;
    p.drawText(pg, { x: W - M - font.widthOfTextAtSize(pg, 7.5), y: FOOTER - 14, size: 7.5, font, color: NAVY_400 });
  });

  return { bytes: await pdf.save(), lines };
}
