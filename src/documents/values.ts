/** Turning what people write on paper and in spreadsheets into plain dates and amounts, or null when it is not clear. */
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function real(year: number, month: number, day: number): string | null {
  const full = year < 100 ? 2000 + year : year;
  const date = new Date(Date.UTC(full, month - 1, day));
  if (full < 1950 || full > 2100 || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

export function readDate(text: string, order: "dmy" | "mdy" = "dmy"): string | null {
  const value = text.trim().replace(/(\d)(st|nd|rd|th)\b/gi, "$1");
  let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/.exec(value);
  if (match) return real(+match[1]!, +match[2]!, +match[3]!);
  match = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4}|\d{2})(?: .*)?$/.exec(value);
  if (match) return order === "dmy" ? real(+match[3]!, +match[2]!, +match[1]!) : real(+match[3]!, +match[1]!, +match[2]!);
  match = /^(\d{1,2})[-\s,.]*([a-z]{3,9})[-\s,.]*(\d{4}|\d{2})$/i.exec(value);
  if (match) return real(+match[3]!, MONTHS.indexOf(match[2]!.slice(0, 3).toLowerCase()) + 1, +match[1]!);
  match = /^([a-z]{3,9})[-\s.]*(\d{1,2})[-\s,.]+(\d{4}|\d{2})$/i.exec(value);
  if (match) return real(+match[3]!, MONTHS.indexOf(match[1]!.slice(0, 3).toLowerCase()) + 1, +match[2]!);
  return null;
}

/** "₦1,500.50", "NGN 1500", "1.500,50" and "(200)" all become plain decimals. Anything unclear is null. */
export function readDecimal(text: string): string | null {
  let value = text.trim().replace(/^[+]/, "");
  let negative = false;
  if (/^\(.*\)$/.test(value)) [negative, value] = [true, value.slice(1, -1)];
  value = value.replace(/^[A-Z]{2,3}(?=[\s₵\d.-])\.?\s*|^[^\d\s.,()-]{1,4}\s*(?=[\d.-])|\s*(?:[A-Z]{3}|[^\d\s.,a-zA-Z()]{1,3}|\/-)$/gu, "").replace(/[\s\u00a0\u202f']/g, "");
  if (value.startsWith("-")) [negative, value] = [true, value.slice(1).replace(/^[^\d.]{1,4}/, "")];
  if (/^\d{1,3}(,\d{2,3})+(\.\d+)?$/.test(value)) value = value.replaceAll(",", "");
  else if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(value)) value = value.replaceAll(".", "").replace(",", ".");
  else if (/^\d+,\d{1,2}$/.test(value)) value = value.replace(",", ".");
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(value)) return null;
  const [whole = "", fraction = ""] = value.split(".");
  const plain = `${whole.replace(/^0+(?=\d)/, "") || "0"}${fraction ? `.${fraction}` : ""}`;
  return negative && Number(plain) !== 0 ? `-${plain}` : plain;
}
