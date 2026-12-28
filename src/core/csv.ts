/**
 * One spreadsheet cell. Text that a spreadsheet would run as a formula is given a leading apostrophe, so a product
 * named =HYPERLINK(...) stays a name. Plain numbers are left alone, or negative amounts would stop adding up.
 */
export function csvCell(value: string | number | null | undefined): string {
  let text = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(text) && !/^[+-]?\d+(\.\d+)?$/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** The mark at the front tells Excel the file is UTF-8, without which ₦ and é come out wrong. */
export const toCsv = (rows: readonly (readonly (string | number | null | undefined)[])[]) => `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
