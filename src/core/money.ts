import { z } from "zod";
import { AppError } from "./errors";

/** Decimal amount in major units, e.g. "1500.50". Strings avoid floating point and 100x unit mistakes. */
export const amountInput = z
  .string()
  .regex(/^\d{1,12}(\.\d{1,3})?$/, "Use a plain decimal such as 1500.50")
  .describe('Amount in major currency units as a plain decimal string, e.g. "1500.50"');

const QUANTITY = /^\d{1,9}(\.\d{1,3})?$/;

/** Like quantityInput, but zero is allowed: an empty shelf is a valid count. */
export const stockInput = z.string().regex(QUANTITY, "Use a plain decimal such as 2.5");

export const quantityInput = z
  .string()
  .regex(QUANTITY, "Use a plain decimal such as 2.5")
  .refine((value) => Number(value) > 0, "Quantity must be greater than zero")
  .describe('Quantity in the product\'s unit as a plain decimal string, e.g. "2.5"');

export interface Money {
  minor: number;
  display: string;
}

const formatters = new Map<string, Intl.NumberFormat>();

function formatter(currency: string): Intl.NumberFormat {
  let format = formatters.get(currency);
  if (!format) {
    format = new Intl.NumberFormat("en", { style: "currency", currency, currencyDisplay: "narrowSymbol" });
    formatters.set(currency, format);
  }
  return format;
}

const decimals = (currency: string) => formatter(currency).resolvedOptions().maximumFractionDigits ?? 2;

/** Guards every figure that leaves integer-safe range, including sums returned by Postgres. */
export function safeInteger(value: number | bigint | string): number {
  const result = Number(value);
  if (!Number.isSafeInteger(result)) throw new AppError("invalid", "Amount is too large");
  return result;
}

function parseScaled(value: string, scale: number, label: string): number {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(value);
  const fraction = match?.[2]?.replace(/0+$/, "") ?? "";
  if (!match || fraction.length > scale) {
    throw new AppError("invalid", `${label} "${value}" can have at most ${scale} decimal places`);
  }
  return safeInteger(BigInt(match[1] + fraction.padEnd(scale, "0")));
}

function formatScaled(value: number, scale: number): string {
  const digits = String(Math.abs(value)).padStart(scale + 1, "0");
  const fraction = scale ? digits.slice(-scale) : "";
  return `${value < 0 ? "-" : ""}${digits.slice(0, digits.length - scale)}${fraction && `.${fraction}`}`;
}

export const parseAmount = (value: string, currency: string) => parseScaled(value, decimals(currency), "Amount");
export const formatAmount = (minor: number, currency: string) => formatScaled(minor, decimals(currency));
export const parseQuantity = (value: string) => parseScaled(value, 3, "Quantity");
/** A tax percentage in thousandths of a percent: "7.5" is 7500. */
export const parseRate = (value: string) => parseScaled(value, 3, "Rate");
export const formatQuantity = (milli: number) => formatScaled(milli, 3).replace(/\.?0+$/, "");

export function money(minor: number, currency: string): Money {
  // Formatting the decimal string keeps full precision; Intl accepts it without going through a float.
  return { minor, display: formatter(currency).format(formatAmount(minor, currency) as Intl.StringNumericLiteral) };
}

/** `part` out of `whole` of an amount, rounded half up to the minor unit. */
export function share(amountMinor: number, part: number, whole: number): number {
  if (whole <= 0) return 0;
  return safeInteger((BigInt(amountMinor) * BigInt(part) * 2n + BigInt(whole)) / (2n * BigInt(whole)));
}

/** Splits an amount in proportion to the weights. The parts always add up to exactly the amount. */
export function allocate(amountMinor: number, weights: readonly number[]): number[] {
  const whole = safeInteger(weights.reduce((sum, weight) => sum + weight, 0));
  let weightSoFar = 0;
  let givenSoFar = 0;
  return weights.map((weight) => {
    weightSoFar += weight;
    const part = share(amountMinor, weightSoFar, whole) - givenSoFar;
    givenSoFar += part;
    return part;
  });
}

/** quantity × unit price, rounded half up to the minor unit. */
export function lineTotal(quantityMilli: number, unitMinor: number): number {
  return safeInteger((BigInt(quantityMilli) * BigInt(unitMinor) + 500n) / 1000n);
}
