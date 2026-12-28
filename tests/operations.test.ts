import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { products } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import { type Ctx, today } from "@/core/context";
import { addMember, decide, everything, execute, newBusiness, newProduct, query, submit } from "./helpers";

let owner: Ctx;
beforeEach(async () => {
  owner = await newBusiness();
});

const summary = (ctx = owner) => query(ctx, "business_summary", everything);
const stock = async (ctx = owner) => (await query(ctx, "list_products"))[0].onHand;

const changeProduct = (id: string, values: Partial<typeof products.$inferInsert>) =>
  withTenant({ businessId: owner.business.id, userId: owner.userId }, (tx) =>
    tx.update(products).set(values).where(eq(products.id, id)),
  );

describe("figures", () => {
  it("adds up sales, credit, expenses and cash", async () => {
    const productId = await newProduct(owner);
    const { customerId } = await execute(owner, "create_customer", { name: "Ada" });
    await execute(owner, "record_sale", {
      customerId,
      items: [{ productId, quantity: "2.5" }],
      discount: "50",
      tax: "100",
      payment: { method: "cash", amount: "1000" },
    });
    await execute(owner, "record_expense", { category: "transport", description: "Fuel", amount: "200.25", method: "cash" });
    await execute(owner, "record_customer_payment", { customerId, amount: "800", method: "transfer" });

    expect(await summary()).toMatchObject({
      salesCount: 1,
      revenue: { minor: 370000 }, // 2.5 × 1500 − 50
      taxCollected: { minor: 10000 },
      costOfGoods: { minor: 250000 },
      grossProfit: { minor: 120000 },
      expenses: { minor: 20025 },
      netProfit: { minor: 99975, display: "₦999.75" },
      cashIn: { minor: 180000 },
      cashOut: { minor: 20025 },
      customersOweNow: { minor: 200000 }, // 3800 − 1000 − 800
    });
    expect(await stock()).toBe("7.5");
  });

  it("voiding a sale restores stock, cash and balances, and keeps the record", async () => {
    const productId = await newProduct(owner);
    const { customerId } = await execute(owner, "create_customer", { name: "Ada" });
    const { saleId } = await execute(owner, "record_sale", {
      customerId, items: [{ productId, quantity: "3" }], payment: { method: "cash", amount: "500" },
    });
    await execute(owner, "void_sale", { saleId, reason: "Entered twice" });

    expect(await stock()).toBe("10");
    expect(await summary()).toMatchObject({ salesCount: 0, revenue: { minor: 0 }, cashIn: { minor: 0 }, customersOweNow: { minor: 0 } });
    expect(await query(owner, "list_sales", { ...everything, includeVoided: true })).toMatchObject([{ id: saleId, status: "voided" }]);
    await expect(submit(owner, "void_sale", { saleId, reason: "Again" })).rejects.toThrow(/already voided/);
  });

  it("keeps past profit unchanged by using the cost at the time of sale", async () => {
    const productId = await newProduct(owner);
    await execute(owner, "record_sale", { items: [{ productId, quantity: "1" }], payment: { method: "cash" } });
    await changeProduct(productId, { costPriceMinor: 1, salePriceMinor: 1 });
    expect((await summary()).grossProfit.minor).toBe(50000);
  });

  it("refuses overselling, overpaying, future dates and unpaid walk-ins", async () => {
    const productId = await newProduct(owner);
    const items = [{ productId, quantity: "6" }, { productId, quantity: "6" }];
    await expect(submit(owner, "record_sale", { items, payment: { method: "cash" } })).rejects.toThrow(/Not enough Rice/);
    const one = [{ productId, quantity: "1" }];
    await expect(submit(owner, "record_sale", { items: one })).rejects.toThrow(/Choose a customer/);
    await expect(submit(owner, "record_sale", { items: one, payment: { method: "cash", amount: "9999" } })).rejects.toThrow(/more than the sale/);
    await expect(submit(owner, "record_sale", { items: one, payment: { method: "cash" }, occurredOn: "2999-01-01" })).rejects.toThrow(/future/);
  });

  it("cannot oversell under concurrent sales", async () => {
    const productId = await newProduct(owner);
    const sell = () => submit(owner, "record_sale", { items: [{ productId, quantity: "4" }], payment: { method: "cash" } });
    const results = await Promise.allSettled([sell(), sell(), sell(), sell()]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect(await stock()).toBe("2");
  });
});

describe("approvals", () => {
  it("lets staff do routine work but sends sensitive work to the owner", async () => {
    const staff = await addMember(owner, "staff");
    const productId = await newProduct(owner);
    const items = [{ productId, quantity: "1" }];
    expect((await submit(staff, "record_sale", { items, payment: { method: "cash" } })).status).toBe("executed");

    const discounted = await submit(staff, "record_sale", { items, discount: "100", payment: { method: "cash" } });
    expect(discounted).toMatchObject({ status: "pending_approval", level: "owner" });
    expect((await summary()).salesCount).toBe(1);
    await expect(decide(staff, discounted, "approve")).rejects.toThrow(/owner/);

    await decide(owner, discounted, "approve");
    expect((await summary()).salesCount).toBe(2);
    await expect(decide(owner, discounted, "approve")).rejects.toThrow(/Already executed/);
    await expect(submit(staff, "create_product", { name: "X", salePrice: "1", costPrice: "1" })).rejects.toThrow(/manager/);
  });

  it("applies the expense threshold", async () => {
    const manager = await addMember(owner, "manager");
    const expense = { category: "rent", description: "Shop rent", method: "transfer" };
    expect((await submit(manager, "record_expense", { ...expense, amount: "10000" })).status).toBe("executed");
    expect((await submit(manager, "record_expense", { ...expense, amount: "10000.01" })).status).toBe("pending_approval");
  });

  it("makes the copilot ask, even for an owner, and never lets it decide", async () => {
    const agent: Ctx = { ...owner, via: "agent" };
    const outcome = await submit(agent, "record_expense", { category: "other", description: "Tea", amount: "5", method: "cash" });
    expect(outcome).toMatchObject({ status: "pending_approval", level: "confirm", summary: expect.stringContaining("₦5.00") });
    await expect(decide(agent, outcome, "approve")).rejects.toThrow(/Only a person/);
    await decide(owner, outcome, "approve");
    expect((await summary()).expenses.minor).toBe(500);
    expect((await query(owner, "list_activity")).map((e: any) => e.action)).toEqual(
      expect.arrayContaining(["approval.requested", "expense.recorded", "approval.executed"]),
    );
  });

  it("executes the price that was shown, even if the catalogue changes before approval", async () => {
    const productId = await newProduct(owner);
    const sale = await submit({ ...owner, via: "agent" }, "record_sale", {
      items: [{ productId, quantity: "1" }], payment: { method: "cash" },
    });
    await changeProduct(productId, { salePriceMinor: 999900 });
    await decide(owner, sale, "approve");
    expect((await summary()).revenue.minor).toBe(150000);
  });

  it("stays pending if stock has gone by the time it is approved", async () => {
    const agent: Ctx = { ...owner, via: "agent" };
    const productId = await newProduct(owner);
    const sale = await submit(agent, "record_sale", { items: [{ productId, quantity: "8" }], payment: { method: "cash" } });
    await execute(owner, "record_sale", { items: [{ productId, quantity: "5" }], payment: { method: "cash" } });
    await expect(decide(owner, sale, "approve")).rejects.toThrow(/Not enough Rice/);
    expect(await query(owner, "list_approvals")).toHaveLength(1);
    expect((await decide(owner, sale, "reject")).status).toBe("rejected");
    expect(await stock()).toBe("5");
  });
});

describe("idempotency", () => {
  it("runs a repeated request once, even when sent at the same moment", async () => {
    const productId = await newProduct(owner);
    const key = randomUUID();
    const input = { items: [{ productId, quantity: "1" }], payment: { method: "cash" } };
    const [first, second] = await Promise.all([
      submit(owner, "record_sale", input, key),
      submit(owner, "record_sale", input, key),
    ]);
    expect(second).toEqual(first);
    expect((await summary()).salesCount).toBe(1);
    await expect(submit(owner, "record_sale", { ...input, note: "changed" }, key)).rejects.toThrow(/idempotency/);
  });

  it("allows a retry after a failure", async () => {
    const productId = await newProduct(owner, { openingStock: "0" });
    const key = randomUUID();
    const input = { items: [{ productId, quantity: "1" }], payment: { method: "cash" } };
    await expect(submit(owner, "record_sale", input, key)).rejects.toThrow(/Not enough/);
    await execute(owner, "adjust_stock", { productId, countedQuantity: "5", reason: "Delivery" });
    expect((await submit(owner, "record_sale", input, key)).status).toBe("executed");
  });
});

describe("daily totals", () => {
  it("adds up to the period's totals, with every day present and voided records left out", async () => {
    const shop = await newBusiness();
    const day = (days: number) => today(shop.business.timezone, new Date(Date.now() - days * 86_400_000));
    const productId = await newProduct(shop);
    const customerId = (await execute(shop, "create_customer", { name: "Ada" })).customerId;
    await execute(shop, "record_sale", { items: [{ productId, quantity: "2" }], customerId, payment: { method: "cash", amount: "1000" }, tax: "75", occurredOn: day(3) });
    await execute(shop, "record_customer_payment", { customerId, amount: "500.50", method: "transfer", occurredOn: day(1) });
    await execute(shop, "record_expense", { category: "transport", description: "Fuel", amount: "320.25", method: "cash", occurredOn: day(1) });
    const { expenseId } = await execute(shop, "record_expense", { category: "rent", description: "Mistake", amount: "900", method: "cash", occurredOn: day(2) });
    await execute(shop, "void_expense", { expenseId, reason: "Entered twice" });

    const period = { from: day(3), to: day(0) };
    const days = await query(shop, "daily_totals", period);
    const totals = await query(shop, "business_summary", period);
    expect(days.map((item: any) => item.date)).toEqual([day(3), day(2), day(1), day(0)]);
    for (const field of ["revenue", "cashIn", "cashOut"]) {
      expect(days.reduce((sum: number, item: any) => sum + item[field].minor, 0)).toBe(totals[field].minor);
    }
    expect(totals).toMatchObject({ revenue: { minor: 3000_00 }, cashIn: { minor: 1500_50 }, cashOut: { minor: 320_25 } });
  });

  it("refuses staff, and periods too long to chart", async () => {
    const shop = await newBusiness();
    const period = { from: "2026-01-01", to: "2026-04-02" };
    expect(await query(shop, "daily_totals", period)).toHaveLength(92);
    await expect(query(shop, "daily_totals", { ...period, to: "2026-04-03" })).rejects.toThrow("92 days");
    await expect(query(await addMember(shop, "staff"), "daily_totals", period)).rejects.toThrow();
  });
});
