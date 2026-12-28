import type { Tx } from "@/db/client";
import { accounts, expenseCategories } from "@/db/schema";

/** A starting point the owner can rename and add to. drizzle/0003 gave the same to businesses that already existed. */
const EXPENSE_CATEGORIES = [
  ["transport", "Transportation"],
  ["rent", "Rent"],
  ["utilities", "Utilities"],
  ["salaries", "Staff costs"],
  ["maintenance", "Repairs and maintenance"],
  ["marketing", "Marketing"],
  ["packaging", "Packaging"],
  ["supplies", "Supplies"],
  ["taxes", "Taxes and levies"],
  ["bank_charges", "Bank charges"],
  ["other", "Other"],
] as const;

export async function addDefaults(tx: Tx, businessId: string) {
  await tx.insert(accounts).values([
    { businessId, name: "Cash", kind: "cash" },
    { businessId, name: "Bank", kind: "bank" },
  ]);
  await tx.insert(expenseCategories).values(EXPENSE_CATEGORIES.map(([slug, name]) => ({ businessId, slug, name })));
}
