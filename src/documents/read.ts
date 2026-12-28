/**
 * Getting the words out of a file. Each reader does this for real or says it cannot. Pictures and scans have no reader
 * yet: something that can see them (OCR, or Claude with vision) plugs in as one more entry in READERS.
 */
import type { Family } from "./inspect";
import { decodeText } from "./inspect";
import { readTable } from "./table";

export interface PageText {
  /** Page of a PDF, or place of a sheet in a workbook. Null where there are no pages. */
  page: number | null;
  /** Lines as they appear, with a tab wherever a column starts. */
  text: string;
}

export interface DocumentReader {
  name: string;
  families: readonly Family[];
  read(bytes: Buffer): Promise<PageText[]>;
}

const MAX_PAGES = 200;
const MAX_CHARS = 1_000_000;

interface Piece { text: string; x: number; y: number; width: number; size: number }

/** Puts the loose pieces of a PDF page back into lines. A wide gap is a new column, a narrow one is a space. */
export function toLines(pieces: Piece[]): string {
  const rows: Piece[][] = [];
  for (const piece of [...pieces].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const row = rows.at(-1);
    if (row && Math.abs(row[0]!.y - piece.y) <= Math.max(2, piece.size * 0.4)) row.push(piece);
    else rows.push([piece]);
  }
  return rows
    .map((row) => {
      row.sort((a, b) => a.x - b.x);
      return row.reduce((line, piece, index) => {
        const before = row[index - 1];
        if (!before) return piece.text;
        const gap = piece.x - (before.x + before.width);
        return line + (gap > piece.size * 0.9 ? "\t" : gap > piece.size * 0.12 && !line.endsWith(" ") ? " " : "") + piece.text;
      }, "");
    })
    .join("\n");
}

const pdf: DocumentReader = {
  name: "pdf-text",
  families: ["pdf"],
  async read(bytes) {
    const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0, disableFontFace: true, stopAtErrors: false });
    try {
      const file = await task.promise;
      const pages: PageText[] = [];
      for (let number = 1; number <= Math.min(file.numPages, MAX_PAGES); number++) {
        const page = await file.getPage(number);
        const { items } = await page.getTextContent();
        const pieces = items.flatMap((item) => ("str" in item && item.str.trim() ? [{ text: item.str, x: item.transform[4], y: item.transform[5], width: item.width, size: Math.abs(item.transform[3]) || item.height || 10 }] : []));
        pages.push({ page: number, text: toLines(pieces) });
        page.cleanup();
      }
      return pages;
    } finally {
      await task.destroy();
    }
  },
};

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " };

const word: DocumentReader = {
  name: "word-text",
  families: ["word"],
  async read(bytes) {
    const { default: mammoth } = await import("mammoth");
    const { value } = await mammoth.convertToHtml({ buffer: bytes }, { convertImage: mammoth.images.imgElement(async () => ({ src: "" })) });
    const text = value
      .replace(/<td[^>]*>([\s\S]*?)<\/td>/g, (_, cell: string) => `${cell.replace(/<\/p>\s*<p[^>]*>/g, " ").replace(/<[^>]+>/g, "")}\t`)
      .replace(/<br\s*\/?>|<\/(p|tr|h[1-6]|li)>/g, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&(#39|\w+);/g, (whole, name: string) => ENTITIES[name] ?? whole);
    return [{ page: null, text: text.split("\n").map((line) => line.trim()).filter(Boolean).join("\n") }];
  },
};

const table = (name: string, family: "excel" | "csv"): DocumentReader => ({
  name,
  families: [family],
  async read(bytes) {
    const sheets = await readTable(family, bytes);
    return sheets.map((sheet, index) => ({ page: family === "excel" ? index + 1 : null, text: sheet.rows.map((row) => row.join("\t").trimEnd()).filter(Boolean).join("\n") }));
  },
});

const plain: DocumentReader = {
  name: "plain-text",
  families: ["text"],
  async read(bytes) {
    return [{ page: null, text: decodeText(bytes) ?? "" }];
  },
};

export const READERS: readonly DocumentReader[] = [pdf, word, table("excel-text", "excel"), table("csv-text", "csv"), plain];
export const readerFor = (family: Family) => READERS.find((reader) => reader.families.includes(family)) ?? null;

/** Postgres cannot keep a NUL, and nobody needs a million words of one file searched. */
export function tidy(pages: PageText[]): PageText[] {
  let room = MAX_CHARS;
  return pages.map((page) => {
    const text = page.text.replaceAll("\u0000", "").slice(0, Math.max(0, room));
    room -= text.length;
    return { ...page, text };
  });
}
