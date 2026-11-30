// Flyvera branding for generated PDFs (pdf-lib): colours, A4 size, the plane logo, safe text for the standard
// PDF fonts, and the diagonal "SAMPLE — NOT VALID FOR TRAVEL" watermark. Shared by the SAMPLE itinerary and
// the SAMPLE ticket PDFs.
import { degrees, rgb, type PDFFont, type PDFPage } from "pdf-lib";

export const BRAND = {
  NAVY: rgb(0.043, 0.122, 0.227), // #0b1f3a
  NAVY_700: rgb(0.106, 0.227, 0.388), // #1b3a63
  NAVY_400: rgb(0.325, 0.463, 0.671), // #5376ab
  NAVY_100: rgb(0.839, 0.882, 0.941), // #d6e1f0
  NAVY_50: rgb(0.933, 0.953, 0.98), // #eef3fa
  SKY: rgb(0.055, 0.647, 0.914), // #0ea5e9
  SKY_LIGHT: rgb(0.878, 0.949, 0.996), // #e0f2fe
  GOLD: rgb(0.788, 0.635, 0.153), // #c9a227
  GOLD_LIGHT: rgb(0.984, 0.965, 0.902), // #fbf6e6
  WHITE: rgb(1, 1, 1),
};
export const A4 = { W: 595.28, H: 841.89 };

/** The Flyvera plane, the same shape as the app's logo (src/components/layout/Logo.tsx), on a 24×24 grid. */
export const PLANE =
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

/** "2027-01-15" → "Fri 15 Jan 2027"; no date → the given fallback. */
export const longDate = (d: string | null, fallback: string) =>
  d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : fallback;

export const money = (n: number, cur: string | null) => `${cur ?? ""} ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.trim();

/** The Flyvera logo mark: sky rounded square, white plane, gold dot. `top` is the top edge. */
export function drawLogo(page: PDFPage, x: number, top: number, size: number) {
  page.drawSvgPath(`M8 0H${size - 8}Q${size} 0 ${size} 8V${size - 8}Q${size} ${size} ${size - 8} ${size}H8Q0 ${size} 0 ${size - 8}V8Q0 0 8 0Z`, { x, y: top, color: BRAND.SKY });
  page.drawSvgPath(PLANE, { x: x + size * 0.21, y: top - size * 0.21, scale: (size * 0.58) / 24, color: BRAND.WHITE });
  page.drawCircle({ x: x + size - 1, y: top - 1, size: 4.5, color: BRAND.GOLD, borderColor: BRAND.NAVY, borderWidth: 1.5 });
}

/** The diagonal watermark, twice per page, faint so the content stays readable. */
export function drawWatermark(page: PDFPage, bold: PDFFont, label: string) {
  const t = pdfSafe(label);
  const size = 40;
  const tw = bold.widthOfTextAtSize(t, size);
  for (const wy of [A4.H * 0.62, A4.H * 0.27]) {
    page.drawText(t, { x: A4.W / 2 - (tw / 2) * Math.cos(Math.PI / 6), y: wy - (tw / 2) * Math.sin(Math.PI / 6), size, font: bold, color: BRAND.NAVY, opacity: 0.07, rotate: degrees(30) });
  }
}
