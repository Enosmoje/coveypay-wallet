import "server-only";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { Statement } from "./statement";

/**
 * Monthly statement as a PDF (A4), drawn with pdf-lib (free, pure JS).
 * Uses the built-in Helvetica, so text is limited to plain Latin characters.
 */

const NAVY = rgb(0x37 / 255, 0x4d / 255, 0x94 / 255);
const TURQ = rgb(0x1b / 255, 0xa1 / 255, 0xb5 / 255);
const INK = rgb(0.06, 0.09, 0.16);
const MUTED = rgb(0.29, 0.35, 0.44);
const LINE = rgb(0.86, 0.91, 0.96);
const GREEN = rgb(0, 0.48, 0.33);

const zar = (c: number, signed = false) =>
  `${signed ? (c < 0 ? "-" : "+") : c < 0 ? "-" : ""}R ${(Math.abs(c) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const ascii = (t: string) =>
  t
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\x20-\x7E]/g, "?");
const fmtDate = (t: number) => new Date(t + 2 * 3600_000).toISOString().slice(0, 10);

function fit(text: string, font: PDFFont, size: number, max: number) {
  let t = ascii(text);
  if (font.widthOfTextAtSize(t, size) <= max) return t;
  while (t.length > 1 && font.widthOfTextAtSize(t + "...", size) > max) t = t.slice(0, -1);
  return t + "...";
}

export async function statementPdf(s: Statement, holder: string, email: string | null): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`CoveyPay statement ${s.label}`);
  pdf.setAuthor("CoveyPay");
  pdf.setSubject(`Account statement for ${ascii(holder)}, ${s.label}`);
  pdf.setLanguage("en-ZA");
  pdf.setCreator("CoveyPay prototype");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const W = 595.28, H = 841.89, M = 40;
  const pages: PDFPage[] = [];
  let page!: PDFPage;
  let y = 0;

  // Table columns (x positions)
  const col = { date: M, desc: M + 62, chan: M + 250, amt: W - M - 92, bal: W - M };

  const header = (first: boolean) => {
    page = pdf.addPage([W, H]);
    pages.push(page);
    page.drawRectangle({ x: 0, y: H - (first ? 110 : 56), width: W, height: first ? 110 : 56, color: NAVY });
    page.drawRectangle({ x: 0, y: H - (first ? 110 : 56), width: W, height: 3, color: TURQ });
    page.drawText("CoveyPay", { x: M, y: H - 36, size: 18, font: bold, color: rgb(1, 1, 1) });
    page.drawText(`Statement  |  ${s.label}`, { x: W - M - bold.widthOfTextAtSize(`Statement  |  ${s.label}`, 11), y: H - 33, size: 11, font: bold, color: rgb(1, 1, 1) });
    if (first) {
      page.drawText(fit(holder, font, 11, 300), { x: M, y: H - 62, size: 11, font, color: rgb(1, 1, 1) });
      if (email) page.drawText(fit(email, font, 9, 300), { x: M, y: H - 77, size: 9, font, color: rgb(0.85, 0.89, 0.96) });
      const period = `Period: ${fmtDate(s.from)} to ${fmtDate(s.to - 1)}`;
      page.drawText(period, { x: W - M - font.widthOfTextAtSize(period, 9), y: H - 62, size: 9, font, color: rgb(0.85, 0.89, 0.96) });
      const gen = `Generated: ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`;
      page.drawText(gen, { x: W - M - font.widthOfTextAtSize(gen, 9), y: H - 77, size: 9, font, color: rgb(0.85, 0.89, 0.96) });
      y = H - 140;
    } else {
      y = H - 84;
    }
  };

  const tableHead = () => {
    page.drawText("Date", { x: col.date, y, size: 8.5, font: bold, color: MUTED });
    page.drawText("Description", { x: col.desc, y, size: 8.5, font: bold, color: MUTED });
    page.drawText("Type", { x: col.chan, y, size: 8.5, font: bold, color: MUTED });
    const a = "Amount", b = "Balance";
    page.drawText(a, { x: col.amt - bold.widthOfTextAtSize(a, 8.5), y, size: 8.5, font: bold, color: MUTED });
    page.drawText(b, { x: col.bal - bold.widthOfTextAtSize(b, 8.5), y, size: 8.5, font: bold, color: MUTED });
    y -= 6;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.8, color: LINE });
    y -= 14;
  };

  header(true);

  // Summary boxes
  const boxes: [string, string][] = [
    ["Opening balance", zar(s.openingCents)],
    ["Money in", zar(s.moneyInCents)],
    ["Money out", zar(s.moneyOutCents)],
    ["Closing balance", zar(s.closingCents)],
  ];
  const bw = (W - 2 * M - 3 * 10) / 4;
  boxes.forEach(([k, v], i) => {
    const x = M + i * (bw + 10);
    page.drawRectangle({ x, y: y - 34, width: bw, height: 48, color: rgb(0.92, 0.95, 0.98), borderColor: LINE, borderWidth: 0.8 });
    page.drawText(k, { x: x + 8, y: y - 2, size: 8, font, color: MUTED });
    page.drawText(v, { x: x + 8, y: y - 22, size: 12, font: bold, color: i === 3 ? NAVY : INK });
  });
  y -= 60;
  const note = `${s.rows.length} transaction${s.rows.length === 1 ? "" : "s"}  |  FX fees ${zar(s.fxFeesCents)}  |  ${s.declinedCount} declined payment${s.declinedCount === 1 ? "" : "s"} (no money moved)`;
  page.drawText(note, { x: M, y, size: 8.5, font, color: MUTED });
  y -= 14;
  if (s.partial) {
    page.drawText("Note: this demo wallet only keeps its latest transactions, so this statement may be incomplete.", { x: M, y, size: 8.5, font: bold, color: rgb(0.6, 0.35, 0) });
    y -= 14;
  }
  y -= 10;
  tableHead();

  if (!s.rows.length) {
    page.drawText("No transactions this month.", { x: M, y, size: 10, font, color: MUTED });
    y -= 20;
  }

  for (const r of s.rows) {
    const usd = r.originalCurrency === "USD";
    const rowH = usd ? 26 : 16;
    if (y - rowH < 60) {
      header(false);
      tableHead();
    }
    page.drawText(fmtDate(r.date), { x: col.date, y, size: 9, font, color: INK });
    page.drawText(fit(r.description, font, 9, col.chan - col.desc - 8), { x: col.desc, y, size: 9, font, color: INK });
    const last4 = r.card?.match(/\.\.(\d{4})$/)?.[1];
    page.drawText(fit(`${r.channel}${last4 ? ` ..${last4}` : ""}`, font, 8, col.amt - col.chan - 62), { x: col.chan, y, size: 8, font, color: MUTED });
    const amt = zar(r.amountCents, true);
    page.drawText(amt, { x: col.amt - bold.widthOfTextAtSize(amt, 9), y, size: 9, font: bold, color: r.amountCents > 0 ? GREEN : INK });
    const bal = zar(r.balanceCents);
    page.drawText(bal, { x: col.bal - font.widthOfTextAtSize(bal, 9), y, size: 9, font, color: INK });
    if (usd) {
      const fx = `USD ${(r.originalAmountCents / 100).toFixed(2)} at R${Number(r.fxRate).toFixed(4)}/USD, incl. ${zar(r.fxFeeCents)} FX fee`;
      page.drawText(fit(fx, font, 7.5, col.amt - col.desc), { x: col.desc, y: y - 10, size: 7.5, font, color: MUTED });
    }
    y -= rowH;
    page.drawLine({ start: { x: M, y: y + 8 }, end: { x: W - M, y: y + 8 }, thickness: 0.4, color: LINE });
  }

  // Footers
  pages.forEach((p, i) => {
    p.drawText("Prototype Mode: Simulated ZAR balances & virtual cards for demonstration purposes. Not a bank statement.", { x: M, y: 30, size: 7.5, font, color: MUTED });
    const n = `Page ${i + 1} of ${pages.length}`;
    p.drawText(n, { x: W - M - font.widthOfTextAtSize(n, 7.5), y: 30, size: 7.5, font, color: MUTED });
  });

  return pdf.save();
}
