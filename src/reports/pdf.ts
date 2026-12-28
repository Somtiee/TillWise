/** Draws a report as an A4 PDF. Everything on it comes from the saved figures. */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { MARK_PAPER, MARK_SLOT } from "@/components/brand";
import type { ReportOptions } from "./catalogue";
import type { Column, ReportDoc, ReportStamp, Section } from "./doc";
import { isNumeric, showCell, showFact, showMoney, showWhen } from "./format";

/** The light theme's tokens (src/app/globals.css). Paper has no dark mode. */
const INK = "#12152b", MUTED = "#575d7a", LINE = "#dce0ec", BRAND = "#2743d3", SOFT = "#f1f3f9";
const TONES = { ok: ["#0d6e46", "#dff5ea"], warn: ["#8a4b00", "#fdeed8"], danger: ["#b0231f", "#fde7e5"], neutral: ["#575d7a", "#e6e9f3"] } as const;
const MARGIN = 42;
const FOOT = 46;

let fonts: Promise<{ regular: Buffer; bold: Buffer }> | undefined;
/** Read once. The PDF's own fonts have no ₦ and no ọ or ṣ. */
const loadFonts = () => (fonts ??= Promise.all(["Regular", "Bold"].map((weight) => readFile(path.join(process.cwd(), "src/assets/fonts", `Archivo-${weight}.ttf`)))).then(([regular, bold]) => ({ regular: regular!, bold: bold! })));

type Style = Pick<ReportOptions, "dateStyle" | "moneyStyle">;

/** What the page fonts can draw. Anything else, such as an emoji in a shop's name, would come out as an empty box. */
const drawable = (text: string) => text.replace(/[^\u0020-\u007e\u00a0-\u017f\u018f\u0192\u01a0\u01a1\u01af\u01b0\u01e6\u01e7\u01ea\u01eb\u0218-\u021b\u0259\u0300-\u0304\u0309\u0323\u1e62\u1e63\u1ea0-\u1ef9\u2010-\u2022\u2026\u2032\u2033\u2039\u203a\u20a1\u20a3\u20a4\u20a6\u20a7\u20a9\u20ab-\u20ad\u20b1\u20b2\u20b5\u20b9\u20ba\u20bc\u20bd\u2122\u2190-\u2193\u2212\u2248]/gu, "").replace(/\s+/g, " ").trim();

export async function reportPdf(doc: ReportDoc, stamp: ReportStamp, chosen: Style, logo: Buffer | null): Promise<Buffer> {
  const { default: PDFDocument } = await import("pdfkit");
  const { regular, bold } = await loadFonts();
  const landscape = doc.sections.some((section) => section.columns.length > 7);
  // A currency whose sign the font can't draw is written as its code.
  const sign = showMoney(1, doc.currency, "symbol").replace(/[\d.,\s]/g, "");
  const style: Style = chosen.moneyStyle === "symbol" && drawable(sign) !== sign ? { ...chosen, moneyStyle: "code" } : chosen;

  const pdf = new PDFDocument({
    size: "A4", layout: landscape ? "landscape" : "portrait", bufferPages: true, font: regular as never,
    margins: { top: MARGIN, left: MARGIN, right: MARGIN, bottom: FOOT },
    info: { Title: `${doc.title} ${stamp.reference}`, Author: drawable(doc.business.name), Creator: "TILLWISE", CreationDate: stamp.generatedAt },
  });
  const parts: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => pdf.on("data", (part: Buffer) => parts.push(part)).on("end", () => resolve(Buffer.concat(parts))).on("error", reject));
  pdf.registerFont("body", regular as never).registerFont("strong", bold as never);
  const width = pdf.page.width - MARGIN * 2;
  const right = MARGIN + width;
  const bottom = () => pdf.page.height - FOOT;
  const write = (text: string, x: number, y: number, { font = "body", size = 9, color = INK, ...options }: { font?: "body" | "strong"; size?: number; color?: string; width?: number; align?: "left" | "right"; lineGap?: number } = {}) => {
    const shown = drawable(text);
    pdf.font(font).fontSize(size).fillColor(color);
    const height = pdf.heightOfString(shown || " ", options);
    if (shown) pdf.text(shown, x, y, { ...options, height: height + 1 });
    return height;
  };
  const measure = (text: string, font: "body" | "strong", size: number, limit?: number) => {
    pdf.font(font).fontSize(size);
    return limit === undefined ? pdf.widthOfString(drawable(text)) : pdf.heightOfString(drawable(text) || " ", { width: limit });
  };
  const rule = (y: number, color = LINE, weight = 0.6) => pdf.moveTo(MARGIN, y).lineTo(right, y).lineWidth(weight).strokeColor(color).stroke();
  let y = MARGIN;
  const room = (needed: number) => {
    if (y + needed <= bottom()) return false;
    pdf.addPage();
    y = MARGIN;
    return true;
  };

  // ── Heading: whose it is on the left, what it is on the right ──
  const half = width / 2 - 12;
  let left = y;
  if (logo) {
    try {
      const image = (pdf as unknown as { openImage(bytes: Buffer): { width: number; height: number } }).openImage(logo);
      const scale = Math.min(150 / image.width, 46 / image.height);
      pdf.image(logo, MARGIN, y, { width: image.width * scale });
      left += image.height * scale + 8;
    } catch {
      // A picture that can't be drawn must never stop an invoice.
    }
  }
  left += write(doc.business.name, MARGIN, left, { font: "strong", size: 13, width: half }) + 2;
  for (const line of [doc.business.address, [doc.business.phone, doc.business.email].filter(Boolean).join("   "), doc.business.taxNumber && `Tax number ${doc.business.taxNumber}`]) if (line) left += write(line, MARGIN, left, { color: MUTED, width: half }) + 1;
  let side = y + write(doc.title, MARGIN + width / 2, y, { font: "strong", size: 19, color: BRAND, width: width / 2, align: "right" }) + 3;
  side += write(`${stamp.reference}${stamp.revision > 1 ? `, revision ${stamp.revision}` : ""}`, MARGIN + width / 2, side, { font: "strong", size: 10, width: width / 2, align: "right" }) + 2;
  const when = showWhen(doc, stamp, style.dateStyle);
  if (when) side += write(when, MARGIN + width / 2, side, { size: 10, width: width / 2, align: "right" }) + 2;
  if (doc.status) {
    const [text, ground] = TONES[doc.status.tone];
    const size = measure(doc.status.label, "strong", 9) + 16;
    pdf.roundedRect(right - size, side + 2, size, 17, 4).fill(ground);
    write(doc.status.label, right - size, side + 6, { font: "strong", size: 9, color: text, width: size - 8, align: "right" });
    side += 22;
  }
  y = Math.max(left, side) + 10;
  if (doc.business.isDemo) {
    pdf.rect(MARGIN, y, width, 18).fill(TONES.warn[1]);
    write("Demo shop. Every name and figure here is invented.", MARGIN + 8, y + 5, { font: "strong", size: 8.5, color: TONES.warn[0], width: width - 16 });
    y += 26;
  }
  rule(y);
  y += 12;

  // ── Who it is for, and the facts about it ──
  const dates = doc.facts.map((fact) => [fact.label, showFact(fact, style.dateStyle)] as const);
  if (doc.parties.length || dates.length) {
    const start = y;
    let [a, b] = [start, start];
    for (const party of doc.parties) {
      a += write(party.label, MARGIN, a, { size: 8.5, color: MUTED, width: half }) + 1;
      a += write(party.name, MARGIN, a, { font: "strong", size: 11, width: half }) + 1;
      for (const line of party.lines) a += write(line, MARGIN, a, { width: half }) + 1;
      a += 6;
    }
    const at = doc.parties.length ? MARGIN + width / 2 + 12 : MARGIN;
    for (const [label, value] of dates) {
      write(label, at, b, { color: MUTED, width: 90 });
      b += Math.max(write(value, at + 95, b, { font: "strong", width: half - 95 }), 11) + 3;
    }
    y = Math.max(a, b) + 6;
  }

  // ── Headline figures ──
  if (doc.summary.length) {
    const gap = 8;
    const box = (width - gap * (doc.summary.length - 1)) / doc.summary.length;
    const labels = Math.max(...doc.summary.map((item) => measure(item.label, "body", 8.5, box - 18)));
    room(labels + 40);
    doc.summary.forEach((item, index) => {
      const x = MARGIN + index * (box + gap);
      pdf.roundedRect(x, y, box, labels + 32, 5).fill(item.strong ? BRAND : SOFT);
      write(item.label, x + 9, y + 8, { size: 8.5, color: item.strong ? "#ffffff" : MUTED, width: box - 18 });
      const value = showCell(item.value, item.type, doc.currency, style);
      let size = 13;
      while (size > 7 && measure(value, "strong", size) > box - 18) size -= 0.5;
      write(value, x + 9, y + labels + 12, { font: "strong", size, color: item.strong ? "#ffffff" : INK, width: box - 14 });
    });
    y += labels + 46;
  }

  for (const section of doc.sections) table(section);

  function table(section: Section) {
    const { columns, rows, totals } = section;
    const cell = (value: Section["rows"][number][number] | undefined, column: Column) => showCell(value, column.type, doc.currency, style);
    const pad = 5;
    // Figures keep the width they need. Words share what is left, and wrap.
    const natural = columns.map((column, index) => Math.max(measure(column.label, "strong", 8.5), totals ? measure(cell(totals[index], column), "strong", 9) : 0, ...rows.slice(0, 400).map((row) => measure(cell(row[index], column), "body", 9))) + pad * 2);
    const fixed = columns.map((column, index) => isNumeric(column.type) || column.type === "date" || natural[index]! < 62);
    const spare = width - natural.reduce((sum, value, index) => sum + (fixed[index] ? value : 0), 0);
    const wanted = natural.reduce((sum, value, index) => sum + (fixed[index] ? 0 : value), 0);
    let sizes = natural.map((value, index) => (fixed[index] || !wanted ? value : Math.max(58, (value / wanted) * spare)));
    const total = sizes.reduce((sum, value) => sum + value, 0);
    // With no words to stretch, the first column takes the slack. If it is all too wide, everything narrows alike.
    if (total > width) sizes = sizes.map((value) => (value * width) / total);
    else sizes[0]! += width - total;
    const lefts = sizes.map((_, index) => MARGIN + sizes.slice(0, index).reduce((sum, value) => sum + value, 0));
    const alignOf = (column: Column) => (isNumeric(column.type) ? "right" : "left") as "right" | "left";

    const line = (texts: string[], font: "body" | "strong", size: number, color: string, before?: (height: number) => void) => {
      const height = Math.max(...texts.map((text, index) => measure(text, font, size, sizes[index]! - pad * 2))) + 8;
      before?.(height);
      texts.forEach((text, index) => write(text, lefts[index]! + pad, y + 4.5, { font, size, color, width: sizes[index]! - pad * 2, align: alignOf(columns[index]!) }));
      return height;
    };
    const heading = () => { y += line(columns.map((column) => column.label), "strong", 8.5, MUTED, (height) => pdf.rect(MARGIN, y, width, height).fill(SOFT)); };

    room(rows.length ? 78 : 50);
    y += write(section.title, MARGIN, y, { font: "strong", size: 11.5, width }) + 2;
    if (section.note) y += write(section.note, MARGIN, y, { size: 8.5, color: MUTED, width }) + 2;
    y += 4;
    if (!rows.length) {
      y += write(section.empty || "Nothing to show.", MARGIN, y, { color: MUTED, width }) + 18;
      return;
    }
    heading();
    for (const row of rows) {
      const texts = columns.map((column, index) => cell(row[index], column));
      const height = Math.max(...texts.map((text, index) => measure(text, "body", 9, sizes[index]! - pad * 2))) + 8;
      if (room(height)) heading();
      line(texts, "body", 9, INK);
      y += height;
      rule(y);
    }
    if (totals) {
      if (room(24)) heading();
      y += line(totals.map((value, index) => cell(value, columns[index]!)), "strong", 9, INK, () => rule(y, INK, 1));
    }
    y += 18;
  }

  // ── What it comes to ──
  if (doc.totals.length) {
    const box = Math.min(270, width);
    room(doc.totals.length * 19 + 8);
    for (const item of doc.totals) {
      if (item.strong) pdf.moveTo(right - box, y).lineTo(right, y).lineWidth(0.8).strokeColor(INK).stroke();
      const size = item.strong ? 11.5 : 9.5;
      write(item.label, right - box, y + 5, { font: item.strong ? "strong" : "body", size, color: item.strong ? INK : MUTED, width: box / 2 });
      write(showCell(item.value, item.type, doc.currency, style), right - box / 2, y + 5, { font: item.strong ? "strong" : "body", size, width: box / 2 - 5, align: "right" });
      y += item.strong ? 24 : 18;
    }
    y += 12;
  }
  for (const note of doc.notes) {
    room(measure(note, "body", 9, width) + 4);
    y += write(note, MARGIN, y, { color: MUTED, width }) + 4;
  }

  // ── Foot of every page, once the number of pages is known ──
  const { count } = pdf.bufferedPageRange();
  let made = `Made ${new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: stamp.timezone }).format(stamp.generatedAt)} by ${stamp.generatedBy}`;
  // One line, however long the name of whoever made it.
  const line = measure("M", "body", 8, width - 200);
  if (measure(made, "body", 8, width - 200) > line) {
    while (measure(`${made}…`, "body", 8, width - 200) > line) made = made.slice(0, -1);
    made += "…";
  }
  for (let page = 0; page < count; page++) {
    pdf.switchToPage(page);
    // Writing below the margin would otherwise start another page.
    pdf.page.margins.bottom = 0;
    const foot = pdf.page.height - 30;
    rule(foot - 8);
    pdf.save().translate(MARGIN, foot - 1.5).scale(0.36).path(MARK_SLOT).fill(BRAND).path(MARK_PAPER).fill(BRAND).restore();
    write("TILLWISE", MARGIN + 15, foot, { font: "strong", size: 8, color: BRAND });
    write(made, MARGIN + 66, foot, { size: 8, color: MUTED, width: width - 200 });
    write(`${stamp.reference}   Page ${page + 1} of ${count}`, right - 200, foot, { size: 8, color: MUTED, width: 200, align: "right" });
  }
  pdf.end();
  return done;
}
