/**
 * The countries a business can be in, with their default currency and timezone. Africa and the big
 * reserve currencies are up top; everything else is "Other" and the owner picks from the full ISO
 * lists in the next step. Values match ISO 3166-1 alpha-2 and ISO 4217.
 *
 * We do not hardcode tax or accounting rules here. They live with each module.
 */
export interface Country {
  code: string;
  name: string;
  currency: string;
  timezone: string;
}

export const COUNTRIES: readonly Country[] = [
  { code: "NG", name: "Nigeria", currency: "NGN", timezone: "Africa/Lagos" },
  { code: "GH", name: "Ghana", currency: "GHS", timezone: "Africa/Accra" },
  { code: "KE", name: "Kenya", currency: "KES", timezone: "Africa/Nairobi" },
  { code: "ZA", name: "South Africa", currency: "ZAR", timezone: "Africa/Johannesburg" },
  { code: "EG", name: "Egypt", currency: "EGP", timezone: "Africa/Cairo" },
  { code: "US", name: "United States", currency: "USD", timezone: "America/New_York" },
  { code: "GB", name: "United Kingdom", currency: "GBP", timezone: "Europe/London" },
  { code: "CA", name: "Canada", currency: "CAD", timezone: "America/Toronto" },
  { code: "IN", name: "India", currency: "INR", timezone: "Asia/Kolkata" },
  { code: "AE", name: "United Arab Emirates", currency: "AED", timezone: "Asia/Dubai" },
] as const;

const BY_CODE = new Map(COUNTRIES.map((c) => [c.code, c]));

export function countryOf(code: string): Country | undefined {
  return BY_CODE.get(code);
}

/** Currencies the sign-up step offers in addition to a country's default. */
export const CURRENCIES = ["NGN", "GHS", "KES", "ZAR", "EGP", "USD", "GBP", "EUR", "CAD", "INR", "AED"] as const;

export function isCurrency(value: unknown): value is (typeof CURRENCIES)[number] {
  return typeof value === "string" && (CURRENCIES as readonly string[]).includes(value);
}
