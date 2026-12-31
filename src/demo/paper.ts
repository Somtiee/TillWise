/** A plain sample document as a PDF. Each page says that it is one, so a copy that leaves the demo shop can fool nobody. */
export async function samplePaper(title: string, blocks: string[]): Promise<Buffer> {
  const { default: PDFDocument } = await import("pdfkit");
  const page = new PDFDocument({ size: "A4", margin: 56, info: { Title: `${title} (sample)` } });
  const parts: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    page.on("data", (part: Buffer) => parts.push(part)).on("end", () => resolve(Buffer.concat(parts))).on("error", reject);
  });
  page.font("Courier-Bold").fontSize(18).text(title);
  page.moveDown(0.4).fontSize(10).fillColor("#8a4b00").text("SAMPLE DOCUMENT. Every name and figure on it is invented.");
  page.font("Courier").fillColor("#12152b");
  for (const block of blocks) page.moveDown().text(block, { lineGap: 4 });
  page.end();
  return done;
}
