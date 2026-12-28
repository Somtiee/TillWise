/**
 * The categories a new business picks from in onboarding. Values are durable (they land in the
 * database), labels and descriptions can be reworded without a migration. "Other" is always last.
 *
 * Icons use the names in `src/components/icons.tsx`.
 */
export const CATEGORIES = [
  { value: "retail", label: "Retail", description: "Shops that sell to people walking in.", icon: "receipt" },
  { value: "wholesale", label: "Wholesale & distribution", description: "Buying in bulk, selling to other businesses.", icon: "truck" },
  { value: "restaurant", label: "Restaurant & food services", description: "Kitchens, bars, caterers, canteens.", icon: "plate" },
  { value: "pharmacy", label: "Pharmacy & health retail", description: "Drug stores, medical supplies.", icon: "pill" },
  { value: "agriculture", label: "Agriculture & farming", description: "Produce, livestock, farm supplies.", icon: "leaf" },
  { value: "services", label: "Professional services", description: "Consultants, salons, mechanics, bookkeepers.", icon: "briefcase" },
  { value: "other", label: "Other", description: "Anything else. You can change this later.", icon: "box" },
] as const;

export type CategoryValue = (typeof CATEGORIES)[number]["value"];

const SET = new Set<string>(CATEGORIES.map((c) => c.value));

export function isCategory(value: unknown): value is CategoryValue {
  return typeof value === "string" && SET.has(value);
}
