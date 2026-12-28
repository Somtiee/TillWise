/** Real files, made on the spot, so the readers are tested on what people actually upload. */
import PDFDocument from "pdfkit";
import { zipSync } from "fflate";
import writeExcelFile from "write-excel-file/node";

export const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

export function pdfOf(rows: (string | [string, number][])[]): Promise<Buffer> {
  return new Promise((resolve) => {
    const file = new PDFDocument({ size: "A4", margin: 50 });
    const parts: Buffer[] = [];
    file.on("data", (part) => parts.push(part)).on("end", () => resolve(Buffer.concat(parts)));
    let y = 50;
    for (const row of rows) {
      for (const [text, x] of typeof row === "string" ? [[row, 50] as [string, number]] : row) file.text(text, x, y, { lineBreak: false });
      y += 20;
    }
    file.end();
  });
}

const line = (name: string, quantity: string, price: string, total: string): [string, number][] => [[name, 50], [quantity, 260], [price, 340], [total, 450]];
export const invoicePdf = (number = "NG-2041") =>
  pdfOf([
    "Northgate Grains Ltd",
    "14 Dock Road, Apapa, Lagos",
    "INVOICE",
    [["Invoice No:", 50], [number, 160], ["Invoice Date:", 300], ["12/12/2026", 420]],
    [["Bill To:", 50], ["Test Shop", 160], ["Due Date:", 300], ["11 January 2027", 420]],
    line("Description", "Qty", "Unit price", "Amount"),
    line("Rice 50kg", "10", "62,000.00", "620,000.00"),
    line("Brown beans", "25 kg", "1,450.00", "36,250.00"),
    [["Subtotal", 340], ["656,250.00", 450]],
    [["VAT 7.5%", 340], ["49,218.75", 450]],
    [["Total due", 340], ["NGN 705,468.75", 450]],
    "Payment terms: 30 days",
  ]);

const text = (value: string) => new TextEncoder().encode(value);
export function docxOf(paragraphs: string[], table: string[][] = [], extra: Record<string, Uint8Array> = {}): Buffer {
  const p = (words: string) => `<w:p><w:r><w:t xml:space="preserve">${words}</w:t></w:r></w:p>`;
  const rows = table.map((row) => `<w:tr>${row.map((cell) => `<w:tc>${p(cell)}</w:tc>`).join("")}</w:tr>`).join("");
  return Buffer.from(
    zipSync({
      "[Content_Types].xml": text('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
      "_rels/.rels": text('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
      "word/document.xml": text(`<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs.map(p).join("")}${rows ? `<w:tbl>${rows}</w:tbl>` : ""}</w:body></w:document>`),
      ...extra,
    }),
  );
}

export const xlsxOf = (sheets: { sheet: string; data: (string | number | Date | null)[][] }[]): Promise<Buffer> =>
  writeExcelFile(sheets.map(({ sheet, data }) => ({ sheet, data: data.map((row) => row.map((value) => (value instanceof Date ? { value, type: Date, format: "dd/mm/yyyy" } : value))) })) as never).toBuffer();
