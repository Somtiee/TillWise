/** Builds a demo shop with the same commands people use, in a business of its own that is marked as a demo for good. */
import { randomUUID } from "node:crypto";
import { type Business, type Ctx, today } from "@/core/context";
import { runQuery, submitCommand } from "@/core/operations";
import { createBusiness } from "./business";
import { findCommand, findQuery } from "./registry";

export async function createDemo(userId: string): Promise<Business> {
  const business = await createBusiness(userId, {
    name: "Kora Provisions (demo)",
    category: "retail",
    country: "NG",
    currency: "NGN",
    timezone: "Africa/Lagos",
    expenseApprovalMinor: 20_000_00,
    isDemo: true,
  });
  const owner: Ctx = { business, userId, role: "owner", via: "user" };
  const run = async (name: string, input: unknown, ctx = owner): Promise<any> => {
    const outcome = await submitCommand(ctx, findCommand(name), input, randomUUID());
    return outcome.status === "executed" ? outcome.result : outcome;
  };
  const daysAgo = (days: number) => today(business.timezone, new Date(Date.now() - days * 86_400_000));

  const [till, bank] = (await runQuery(owner, findQuery("list_accounts"), {})) as unknown as { id: string }[];
  await run("update_account", { accountId: till!.id, openingBalance: "85000" });
  await run("update_account", { accountId: bank!.id, openingBalance: "1650000" });

  const category = async (name: string) => (await run("save_product_category", { name })).categoryId as string;
  const [grains, cooking, packaged] = [await category("Grains"), await category("Cooking"), await category("Packaged food")];
  const product = async (name: string, sku: string, categoryId: string, unit: string, costPrice: string, salePrice: string, openingStock: string, reorderLevel: string) =>
    (await run("create_product", { name, sku, categoryId, unit, costPrice, salePrice, openingStock, reorderLevel })).productId as string;
  const rice = await product("Rice 50kg", "GR-01", grains, "bag", "62000", "71500", "48", "10");
  const beans = await product("Brown beans", "GR-02", grains, "kg", "1450", "1900", "160", "40");
  const flour = await product("Flour 10kg", "GR-03", grains, "bag", "9200", "10900", "64", "12");
  const oil = await product("Vegetable oil 5L", "CK-01", cooking, "bottle", "9800", "11900", "70", "15");
  const sugar = await product("Sugar 1kg", "CK-02", cooking, "pack", "1350", "1700", "130", "24");
  const tomato = await product("Tomato paste 400g", "PK-01", packaged, "tin", "780", "1050", "250", "48");
  const noodles = await product("Noodles carton", "PK-02", packaged, "carton", "6400", "7600", "9", "10");

  const person = async (name: string, phone: string) => (await run("create_customer", { name, phone })).customerId as string;
  const canteen = await person("Bright Canteen", "0800 000 0001");
  const adaeze = await person("Adaeze O.", "0800 000 0002");
  const bakery = await person("Hilltop Bakery", "0800 000 0003");
  await person("Mama Sade Kitchen", "0800 000 0004");
  const firm = async (name: string, phone: string) => (await run("create_supplier", { name, phone })).supplierId as string;
  const northgate = await firm("Northgate Grains", "0800 000 0011");
  const palmline = await firm("Palmline Oils", "0800 000 0012");

  const expense = (days: number, category: string, description: string, amount: string, method = "transfer", more = {}) =>
    run("record_expense", { occurredOn: daysAgo(days), category, description, amount, method, ...more });

  // Ten weeks of trading with a weekly rhythm. Fixed quantities, so every demo shop looks the same.
  const METHODS = ["cash", "transfer", "card"];
  for (let day = 69; day >= 0; day--) {
    const occurredOn = daysAgo(day);
    const weekday = new Date(Date.parse(occurredOn)).getUTCDay();
    if (day === 41) {
      await run("receive_stock", {
        occurredOn,
        supplierId: northgate,
        reference: "NG-0388",
        items: [{ productId: rice, quantity: "40", unitCost: "63500" }, { productId: beans, quantity: "150", unitCost: "1500" }],
        payment: { method: "transfer" },
      });
    }
    if (day === 33) {
      await run("receive_stock", { occurredOn, supplierId: palmline, reference: "PL-207", items: [{ productId: oil, quantity: "60", unitCost: "9950" }], payment: { method: "transfer", amount: "300000" } });
    }
    if (day === 24) await run("pay_supplier", { occurredOn, supplierId: palmline, amount: "297000", method: "transfer", reference: "TRF-7712" });
    if (day === 5) {
      await run("receive_stock", {
        occurredOn,
        supplierId: northgate,
        reference: "NG-0412",
        items: [{ productId: tomato, quantity: "120", unitCost: "800" }, { productId: flour, quantity: "10", unitCost: "9300" }],
        payment: { method: "transfer", amount: "100000" },
      });
    }
    if (weekday === 0) continue;
    const busy = weekday >= 5;
    await run("record_sale", {
      occurredOn,
      items: [
        { productId: beans, quantity: ["2.5", "4", "3", "5.5"][day % 4] },
        { productId: tomato, quantity: String(2 + (day % 4)) },
        ...(day % 2 ? [{ productId: oil, quantity: busy ? "3" : "1" }] : [{ productId: sugar, quantity: busy ? "4" : "2" }]),
        ...(busy ? [{ productId: rice, quantity: day % 3 ? "1" : "2" }] : []),
      ],
      payment: { method: METHODS[day % 3] },
      ...(day % 17 === 6 && { discount: "500" }),
    });
    if (day % 9 === 4) {
      await run("record_sale", {
        occurredOn,
        items: [{ productId: rice, quantity: "3" }, { productId: oil, quantity: "4" }],
        customerId: canteen,
        payment: { method: "transfer", amount: "120000" },
      });
    }
    if (day % 14 === 10) {
      await run("record_sale", { occurredOn, customerId: bakery, items: [{ productId: flour, quantity: "9" }, { productId: sugar, quantity: "6" }], payment: { method: "transfer" } });
    }
    if (day === 6) await run("record_sale", { occurredOn, customerId: adaeze, items: [{ productId: rice, quantity: "2" }, { productId: oil, quantity: "3" }], reference: "INV-0061" });
    if (weekday === 1) await expense(day, "transport", "Delivery van fuel", ["18500", "16200", "19800"][day % 3]!);
    if (weekday === 3) await expense(day, "utilities", "Electricity token", "15000");
    if (weekday === 6) await run("transfer_money", { occurredOn, fromAccountId: till!.id, toAccountId: bank!.id, amount: "30000", note: "Week's cash paid in" });
    if (day % 30 === 8) await expense(day, "salaries", "Part-time assistant", "45000");
    if (day % 30 === 20) await expense(day, "rent", "Shop rent", "60000", "transfer", { documentRef: "Lease 2026" });
    if (day % 21 === 1) await expense(day, "packaging", "Nylon bags", "6200", "cash");
    if (day === 18) await run("record_stock_loss", { occurredOn, productId: tomato, quantity: "4", reason: "Dented tins" });
  }
  await run("record_customer_payment", { occurredOn: daysAgo(3), customerId: canteen, amount: "250000", method: "transfer" });

  // A sale with goods brought back, so the receipt shows a return and a refund.
  const { saleId } = await run("record_sale", { occurredOn: daysAgo(4), customerId: bakery, items: [{ productId: flour, quantity: "3" }, { productId: noodles, quantity: "2" }], payment: { method: "cash" } });
  const { items } = (await runQuery(owner, findQuery("get_sale"), { saleId })) as unknown as { items: { id: string }[] };
  await run("return_sale", { saleId, occurredOn: daysAgo(3), items: [{ saleItemId: items[0]!.id, quantity: "1" }], reason: "Bag was split", refund: { method: "cash" } });
  await run("save_sale_draft", { label: "Mama Sade Kitchen, not collected", sale: { items: [{ productId: beans, quantity: "10" }, { productId: oil, quantity: "2" }], payment: { method: "cash" } } });

  // Two entries the copilot drafted, waiting for a decision.
  const copilot: Ctx = { ...owner, via: "agent" };
  await run("record_expense", { category: "transport", description: "Dispatch rider", amount: "3500", method: "cash" }, copilot);
  await run("record_sale", { customerId: adaeze, items: [{ productId: beans, quantity: "10" }], payment: { method: "transfer" } }, copilot);
  return business;
}
