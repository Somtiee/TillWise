import { formatAmount, money } from "@/core/money";

const UNITS = [[1e9, "B"], [1e6, "M"], [1e3, "K"]] as const;

/**
 * Axis labels only; every quoted amount uses the full figure from the server. Written by hand because Node and
 * browsers disagree about compact Intl formatting, which breaks hydration.
 */
export function compactMoney(minor: number, currency: string): string {
  const symbol = money(0, currency).display.replace(/[\d.,]/g, "");
  const major = Number(formatAmount(minor, currency));
  const [size, unit] = UNITS.find(([limit]) => major >= limit) ?? [1, ""];
  return `${symbol}${Math.round((major / size) * 10) / 10}${unit}`;
}

/** The next round number at or above a value: 1, 2, 2.5 or 5 times a power of ten. */
export function roundUp(value: number): number {
  if (value <= 0) return 0;
  const power = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 2.5, 5, 10].map((step) => step * power).find((step) => step >= value)!;
}

export const dayLabel = (date: string, long = false) =>
  new Intl.DateTimeFormat("en", { day: "numeric", month: "short", ...(long && { weekday: "short" }), timeZone: "UTC" }).format(new Date(date));

/** With the year, for records and receipts that are read long after the day. */
export const fullDate = (date: string) => new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(date));
