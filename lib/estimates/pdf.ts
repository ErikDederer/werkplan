import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { costEstimates, workshops } from "@/lib/db/schema";
import { estimateTotals, formatEuro } from "./totals";
import { winAnsiSafe } from "./text";

/**
 * Kostenvoranschlag as PDF (A4) with pdf-lib's standard Helvetica – no
 * font files, no browser. Standard fonts only cover WinAnsi; other
 * characters (e.g. "ı", Cyrillic names) are transliterated or replaced.
 */

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of winAnsiSafe(text).split("\n")) {
    let line = "";
    for (const word of paragraph.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) > width && line) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  return lines;
}

const de = (iso: string) => iso.split("-").reverse().join(".");

export async function renderEstimatePdf(
  estimate: typeof costEstimates.$inferSelect,
  workshop: typeof workshops.$inferSelect
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Kostenvoranschlag ${estimate.number}`);
  pdf.setAuthor(workshop.name);
  pdf.setLanguage("de-DE");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.07, 0.11, 0.12);
  const muted = rgb(0.35, 0.4, 0.42);
  const teal = rgb(0, 0.235, 0.235);
  const W = 595.28, H = 841.89, M = 56;
  let page: PDFPage = pdf.addPage([W, H]);
  let y = H - M;

  const text = (t: string, x: number, size = 10, f = font, color = ink) =>
    page.drawText(winAnsiSafe(t), { x, y, size, font: f, color });
  const right = (t: string, xRight: number, size = 10, f = font) => {
    const s = winAnsiSafe(t);
    page.drawText(s, { x: xRight - f.widthOfTextAtSize(s, size), y, size, font: f, color: ink });
  };
  const ensure = (needed: number) => {
    if (y - needed < M + 40) {
      page = pdf.addPage([W, H]);
      y = H - M;
    }
  };

  // Header
  text(workshop.legalName || workshop.name, M, 14, bold, teal);
  y -= 16;
  const address = [workshop.street, [workshop.postalCode, workshop.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  text([address, workshop.phone && `Tel. ${workshop.phone}`, workshop.email].filter(Boolean).join(" · "), M, 9, font, muted);
  y -= 40;

  text("Kostenvoranschlag", M, 20, bold);
  right(`Nr. ${estimate.number}`, W - M, 11, bold);
  y -= 16;
  right(`Datum: ${de(estimate.createdAt.toISOString().slice(0, 10))}`, W - M, 9);
  y -= 12;
  if (estimate.validUntil) right(`Gültig bis: ${de(estimate.validUntil)}`, W - M, 9);
  y -= 24;

  const meta: [string, string | null][] = [
    ["Kunde", estimate.customerName],
    ["Fahrzeug", estimate.vehicleLabel],
    ["Kennzeichen", estimate.licensePlate],
  ];
  for (const [label, value] of meta) {
    if (!value) continue;
    text(label, M, 10, font, muted);
    text(value, M + 90, 10);
    y -= 15;
  }
  if (estimate.problemDescription) {
    y -= 6;
    text("Anliegen", M, 10, font, muted);
    for (const line of wrap(estimate.problemDescription, font, 10, W - 2 * M - 90)) {
      text(line, M + 90, 10);
      y -= 14;
    }
  }
  y -= 18;

  // Table
  const cols = { pos: M, desc: M + 30, qty: W - M - 190, unit: W - M - 85, total: W - M };
  page.drawRectangle({ x: M - 4, y: y - 6, width: W - 2 * M + 8, height: 20, color: rgb(0.91, 0.95, 0.94) });
  text("Pos.", cols.pos, 9, bold);
  text("Beschreibung", cols.desc, 9, bold);
  right("Menge", cols.qty + 30, 9, bold);
  right("Einzelpreis", cols.unit + 20, 9, bold);
  right("Gesamt", cols.total, 9, bold);
  y -= 24;
  estimate.items.forEach((item, i) => {
    const lines = wrap(item.description, font, 10, cols.qty - cols.desc - 20);
    ensure(lines.length * 13 + 8);
    text(String(i + 1), cols.pos, 10);
    right(String(item.quantity).replace(".", ","), cols.qty + 30, 10);
    right(formatEuro(item.unitPriceCents), cols.unit + 20, 10);
    right(formatEuro(Math.round(item.quantity * item.unitPriceCents)), cols.total, 10);
    for (const line of lines) {
      text(line, cols.desc, 10);
      y -= 13;
    }
    if (item.durationMinutes) {
      text(`ca. ${Math.round((item.durationMinutes * item.quantity) / 6) / 10} Std. Arbeitszeit`.replace(".", ","), cols.desc, 8, font, muted);
      y -= 12;
    }
    y -= 4;
  });

  const totals = estimateTotals(estimate.items, estimate.vatRate);
  ensure(70);
  page.drawLine({ start: { x: cols.unit - 60, y: y + 4 }, end: { x: W - M, y: y + 4 }, thickness: 0.5, color: muted });
  y -= 10;
  for (const [label, value, b] of [
    ["Summe netto", totals.netCents, false],
    [`zzgl. ${String(estimate.vatRate).replace(".", ",")} % MwSt.`, totals.vatCents, false],
    ["Gesamtbetrag", totals.grossCents, true],
  ] as const) {
    text(label, cols.unit - 60, 10, b ? bold : font);
    right(formatEuro(value), W - M, 10, b ? bold : font);
    y -= 15;
  }
  y -= 16;

  const closing = [
    estimate.notes,
    "Dieser Kostenvoranschlag ist unverbindlich. Sollte sich bei der Arbeit zeigen, dass die Kosten wesentlich höher ausfallen, informieren wir Sie vorher (§ 649 BGB). Teilepreise können je nach Hersteller abweichen.",
  ].filter(Boolean) as string[];
  for (const block of closing) {
    const lines = wrap(block, font, 9, W - 2 * M);
    ensure(lines.length * 12 + 8);
    for (const line of lines) {
      text(line, M, 9, font, muted);
      y -= 12;
    }
    y -= 8;
  }

  for (const p of pdf.getPages()) {
    p.drawText(winAnsiSafe(`${workshop.name} · ${estimate.number} · Konzeptprojekt (Demo)`), {
      x: M, y: 30, size: 7, font, color: muted,
    });
  }
  return pdf.save();
}
