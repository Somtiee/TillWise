/** Fills an empty local database with a fictional shop, using the same commands as the app. */
import { randomUUID } from "node:crypto";
import { upsertUser } from "@/auth/session";
import { type Ctx, today } from "@/core/context";
import { submitCommand } from "@/core/operations";
import { businessesOf, createBusiness } from "@/modules/business";
import { findCommand } from "@/modules/registry";

const email = process.env.DEV_USER_EMAIL;
if (!email) throw new Error("Set DEV_USER_EMAIL (see .env.example)");
const userId = await upsertUser({ workosUserId: `dev:${email}`, email, name: "Demo Owner" });
if ((await businessesOf(userId)).length > 0) {
  console.log("Already seeded.");
  process.exit(0);
}

const business = await createBusiness(userId, {
  name: "Kora Provisions (demo)",
  currency: "NGN",
  timezone: "Africa/Lagos",
  expenseApprovalMinor: 20_000_00,
});
const owner: Ctx = { business, userId, role: "owner", via: "user" };

async function run(name: string, input: unknown, ctx = owner): Promise<any> {
  const outcome = await submitCommand(ctx, findCommand(name), input, randomUUID());
  return outcome.status === "executed" ? outcome.result : outcome;
}
const daysAgo = (days: number) => today(business.timezone, new Date(Date.now() - days * 86_400_000));

const product = async (name: string, unit: string, costPrice: string, salePrice: string, openingStock: string, reorderLevel: string) =>
  (await run("create_product", { name, unit, costPrice, salePrice, openingStock, reorderLevel })).productId as string;
const rice = await product("Rice 50kg", "bag", "62000", "71500", "24", "8");
const oil = await product("Vegetable oil 5L", "bottle", "9800", "11900", "30", "10");
const beans = await product("Brown beans", "kg", "1450", "1900", "60", "20");
const sugar = await product("Sugar 1kg", "pack", "1350", "1700", "15", "12");

const customer = async (name: string, phone: string) => (await run("create_customer", { name, phone })).customerId as string;
const canteen = await customer("Bright Canteen", "0800 000 0001");
const adaeze = await customer("Adaeze O.", "0800 000 0002");

const cash = { method: "cash" };
await run("record_sale", { occurredOn: daysAgo(18), customerId: canteen, items: [{ productId: rice, quantity: "5" }, { productId: oil, quantity: "6" }], payment: { method: "transfer", amount: "250000" } });
await run("record_sale", { occurredOn: daysAgo(12), items: [{ productId: beans, quantity: "12.5" }, { productId: sugar, quantity: "4" }], payment: cash });
await run("record_sale", { occurredOn: daysAgo(6), customerId: adaeze, items: [{ productId: rice, quantity: "2" }, { productId: oil, quantity: "3" }] });
await run("record_sale", { occurredOn: daysAgo(2), items: [{ productId: rice, quantity: "10" }], payment: { method: "card" } });
await run("record_sale", { occurredOn: daysAgo(0), items: [{ productId: oil, quantity: "2" }, { productId: beans, quantity: "3" }], payment: cash });
await run("record_customer_payment", { occurredOn: daysAgo(4), customerId: canteen, amount: "100000", method: "transfer" });

const expense = (days: number, category: string, description: string, amount: string) =>
  run("record_expense", { occurredOn: daysAgo(days), category, description, amount, method: "transfer" });
await expense(15, "transport", "Delivery van fuel", "18500");
await expense(9, "utilities", "Electricity token", "15000");
await expense(5, "salaries", "Part-time assistant", "45000");
await expense(1, "supplies", "Nylon bags", "6200");

await run("record_expense", { category: "transport", description: "Dispatch rider", amount: "3500", method: "cash" }, { ...owner, via: "agent" });
console.log(`Seeded ${business.name}.`);
process.exit(0);
