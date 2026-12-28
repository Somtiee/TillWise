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
  category: "retail",
  country: "NG",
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
const rice = await product("Rice 50kg", "bag", "62000", "71500", "95", "10");
const oil = await product("Vegetable oil 5L", "bottle", "9800", "11900", "130", "15");
const beans = await product("Brown beans", "kg", "1450", "1900", "310", "40");
const sugar = await product("Sugar 1kg", "pack", "1350", "1700", "130", "24");
const flour = await product("Flour 10kg", "bag", "9200", "10900", "64", "12");
const tomato = await product("Tomato paste 400g", "tin", "780", "1050", "260", "48");

const customer = async (name: string, phone: string) => (await run("create_customer", { name, phone })).customerId as string;
const canteen = await customer("Bright Canteen", "0800 000 0001");
const adaeze = await customer("Adaeze O.", "0800 000 0002");
const bakery = await customer("Hilltop Bakery", "0800 000 0003");
await customer("Mama Sade Kitchen", "0800 000 0004");

const expense = (days: number, category: string, description: string, amount: string, method = "transfer") =>
  run("record_expense", { occurredOn: daysAgo(days), category, description, amount, method });

// Ten weeks of trading with a weekly rhythm. Fixed quantities, so every seeded database looks the same.
const METHODS = ["cash", "transfer", "card"];
for (let day = 69; day >= 0; day--) {
  const weekday = new Date(Date.parse(daysAgo(day))).getUTCDay();
  if (weekday === 0) continue;
  const busy = weekday >= 5;
  await run("record_sale", {
    occurredOn: daysAgo(day),
    items: [
      { productId: beans, quantity: ["2.5", "4", "3", "5.5"][day % 4] },
      { productId: tomato, quantity: String(2 + (day % 4)) },
      ...(day % 2 ? [{ productId: oil, quantity: busy ? "3" : "1" }] : [{ productId: sugar, quantity: busy ? "4" : "2" }]),
      ...(busy ? [{ productId: rice, quantity: day % 3 ? "1" : "2" }] : []),
    ],
    payment: { method: METHODS[day % 3] },
  });
  if (day % 9 === 4) {
    const credit = { items: [{ productId: rice, quantity: "3" }, { productId: oil, quantity: "4" }], customerId: canteen };
    await run("record_sale", { ...credit, occurredOn: daysAgo(day), payment: { method: "transfer", amount: "120000" } });
  }
  if (day % 14 === 10) {
    await run("record_sale", { occurredOn: daysAgo(day), customerId: bakery, items: [{ productId: flour, quantity: "9" }, { productId: sugar, quantity: "6" }], payment: { method: "transfer" } });
  }
  if (day === 6) {
    await run("record_sale", { occurredOn: daysAgo(day), customerId: adaeze, items: [{ productId: rice, quantity: "2" }, { productId: oil, quantity: "3" }] });
  }
  if (weekday === 1) await expense(day, "transport", "Delivery van fuel", ["18500", "16200", "19800"][day % 3]!);
  if (weekday === 3) await expense(day, "utilities", "Electricity token", "15000");
  if (day % 30 === 8) await expense(day, "salaries", "Part-time assistant", "45000");
  if (day % 30 === 20) await expense(day, "rent", "Shop rent", "60000");
  if (day % 21 === 1) await expense(day, "supplies", "Nylon bags", "6200", "cash");
}
await run("record_customer_payment", { occurredOn: daysAgo(3), customerId: canteen, amount: "250000", method: "transfer" });

const copilot: Ctx = { ...owner, via: "agent" };
await run("record_expense", { category: "transport", description: "Dispatch rider", amount: "3500", method: "cash" }, copilot);
await run("record_sale", { customerId: adaeze, items: [{ productId: beans, quantity: "10" }], payment: { method: "transfer" } }, copilot);

// A second business with no records, for the switcher and the first-day screens.
await createBusiness(userId, {
  name: "Kora Kitchen (demo)",
  category: "restaurant",
  country: "GH",
  currency: "GHS",
  timezone: "Africa/Accra",
});
console.log(`Seeded ${business.name}.`);
process.exit(0);
