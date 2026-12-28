/** The business engine end to end, against a real database: sales, returns, payments, stock, accounts and figures. */
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { type Ctx, today } from "@/core/context";
import { addMember, decide, everything, execute, newBusiness, newProduct, query, submit } from "./helpers";

let owner: Ctx;
beforeEach(async () => {
  owner = await newBusiness();
});

const summary = (ctx = owner) => query(ctx, "business_summary", everything);
const sale = (saleId: string, ctx = owner) => query(ctx, "get_sale", { saleId });
const product = (productId: string, ctx = owner) => query(ctx, "get_product", { productId });
const customer = async (name = "Ada", ctx = owner) => (await execute(ctx, "create_customer", { name })).customerId as string;
const supplier = async (name = "Mill", ctx = owner) => (await execute(ctx, "create_supplier", { name })).supplierId as string;
const account = async (name: string, ctx = owner) => (await query(ctx, "list_accounts", { includeClosed: true })).find((item: any) => item.name === name);
const day = (ago: number) => today(owner.business.timezone, new Date(Date.now() - ago * 86_400_000));
const cash = { method: "cash" };

describe("sales", () => {
  it("adds configured taxes by default, keeps them on the sale, and lets one sale go without", async () => {
    const productId = await newProduct(owner);
    const { taxRateId } = await execute(owner, "create_tax_rate", { name: "VAT", rate: "7.5" });
    const items = [{ productId, quantity: "2" }];
    const { saleId } = await execute(owner, "record_sale", { items, discount: "1000", payment: cash });
    expect(await sale(saleId)).toMatchObject({
      subtotal: { minor: 3000_00 }, discount: { minor: 1000_00 }, taxes: [{ name: "VAT", rate: "7.5%", amount: { minor: 150_00 } }], total: { minor: 2150_00 }, paidState: "paid",
    });
    const plain = await execute(owner, "record_sale", { items, taxRateIds: [], payment: cash });
    expect(plain.total.minor).toBe(3000_00);
    await execute(owner, "update_tax_rate", { taxRateId, remove: true });
    expect((await sale(saleId)).taxes).toHaveLength(1);
    expect((await execute(owner, "record_sale", { items, payment: cash })).total.minor).toBe(3000_00);
    expect(await summary()).toMatchObject({ revenue: { minor: 8000_00 }, taxCollected: { minor: 150_00 } });
  });

  it("takes several payments until nothing is owed, and never more than that", async () => {
    const productId = await newProduct(owner);
    const customerId = await customer();
    const { saleId } = await execute(owner, "record_sale", { items: [{ productId, quantity: "2" }], customerId, payment: { method: "cash", amount: "1000" } });
    expect(await sale(saleId)).toMatchObject({ owed: { minor: 2000_00 }, paidState: "part_paid" });
    await execute(owner, "record_sale_payment", { saleId, amount: "500", method: "transfer", reference: "TRF-1" });
    await expect(submit(owner, "record_sale_payment", { saleId, amount: "1500.01", method: "cash" })).rejects.toThrow(/Only ₦1,500.00/);
    await execute(owner, "record_sale_payment", { saleId, method: "card" });
    const paid = await sale(saleId);
    expect(paid).toMatchObject({ owed: { minor: 0 }, paid: { minor: 3000_00 }, paidState: "paid" });
    expect(paid.payments.map((item: any) => [item.amount.minor, item.method, item.reference])).toEqual([[1000_00, "cash", null], [500_00, "transfer", "TRF-1"], [1500_00, "card", null]]);
    await expect(submit(owner, "record_sale_payment", { saleId, method: "cash" })).rejects.toThrow(/already fully paid/);
    expect(await summary()).toMatchObject({ customersOweNow: { minor: 0 }, cashIn: { minor: 3000_00 } });
  });

  it("keeps the lines of a sale and a delivery in the order they were entered", async () => {
    const names = ["Yam", "Apple", "Milk", "Bread", "Zobo", "Corn"];
    const items = [];
    for (const name of names) items.push({ productId: await newProduct(owner, { name }), quantity: "1" });
    const { saleId } = await execute(owner, "record_sale", { items, payment: cash });
    const { purchaseId } = await execute(owner, "receive_stock", { items: items.map((item) => ({ ...item, unitCost: "10" })), payment: cash });
    expect((await sale(saleId)).items.map((item: any) => item.name)).toEqual(names);
    expect((await query(owner, "get_purchase", { purchaseId })).items.map((item: any) => item.name)).toEqual(names);
  });

  it("does not call an unpaid sale cash", async () => {
    const productId = await newProduct(owner);
    await execute(owner, "record_sale", { items: [{ productId, quantity: "1" }], customerId: await customer() });
    expect(await summary()).toMatchObject({ revenue: { minor: 1500_00 }, cashIn: { minor: 0 }, customersOweNow: { minor: 1500_00 } });
  });

  it("clears the oldest sales first with a payment towards the balance, and keeps the rest as credit for the next sale", async () => {
    const productId = await newProduct(owner);
    const customerId = await customer();
    const sell = async (occurredOn: string) => (await execute(owner, "record_sale", { items: [{ productId, quantity: "1" }], customerId, occurredOn })).saleId;
    const [newer, older] = [await sell(day(1)), await sell(day(5))];
    await execute(owner, "record_customer_payment", { customerId, amount: "2000", method: "transfer" });
    expect([(await sale(older)).owed.minor, (await sale(newer)).owed.minor]).toEqual([0, 1000_00]);
    const { paymentId } = await execute(owner, "record_customer_payment", { customerId, amount: "1700", method: "cash" });
    const next = await sell(day(0));
    expect([(await sale(newer)).owed.minor, (await sale(next)).owed.minor]).toEqual([0, 800_00]);
    expect((await sale(next)).payments).toMatchObject([{ amount: { minor: 700_00 }, partOf: { minor: 1700_00 } }]);
    await execute(owner, "void_payment", { paymentId, reason: "Bounced" });
    expect([(await sale(newer)).owed.minor, (await sale(next)).owed.minor]).toEqual([1000_00, 1500_00]);
    expect((await summary()).customersOweNow.minor).toBe(2500_00);
  });

  it("moves money from a voided sale's balance payment to what is still open", async () => {
    const productId = await newProduct(owner);
    const customerId = await customer();
    const sell = async () => (await execute(owner, "record_sale", { items: [{ productId, quantity: "1" }], customerId })).saleId;
    const [first, second] = [await sell(), await sell()];
    await execute(owner, "record_customer_payment", { customerId, amount: "1500", method: "cash" });
    await execute(owner, "void_sale", { saleId: first, reason: "Wrong customer" });
    expect((await sale(second)).owed.minor).toBe(0);
    expect(await summary()).toMatchObject({ customersOweNow: { minor: 0 }, cashIn: { minor: 1500_00 } });
  });

  it("holds a draft without touching stock or figures, and records it once", async () => {
    const productId = await newProduct(owner);
    const draft = { items: [{ productId, quantity: "4" }], payment: cash };
    const { draftId } = await execute(owner, "save_sale_draft", { label: "Ada, 4 bags", sale: draft });
    expect((await product(productId)).onHand).toBe("10");
    expect(await summary()).toMatchObject({ salesCount: 0, cashIn: { minor: 0 } });
    expect((await query(owner, "list_transactions")).total).toBe(0);
    const post = () => submit(owner, "record_sale", { ...draft, draftId });
    const results = await Promise.allSettled([post(), post()]);
    expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await product(productId)).onHand).toBe("6");
    expect(await query(owner, "list_sale_drafts")).toEqual([]);
  });

  it("goes below zero only when the owner says so, and writes that down", async () => {
    const productId = await newProduct(owner, { openingStock: "1" });
    const input = { items: [{ productId, quantity: "3" }], payment: cash };
    await expect(submit(owner, "record_sale", input)).rejects.toThrow(/Not enough Rice: 1 bag in stock, 3 needed/);
    const staff = await addMember(owner, "staff");
    expect(await submit(staff, "record_sale", { ...input, allowNegativeStock: true })).toMatchObject({ status: "pending_approval", level: "owner", summary: expect.stringContaining("leaves Rice stock at -2 bag") });
    const { saleId } = await execute(owner, "record_sale", { ...input, allowNegativeStock: true });
    expect((await product(productId)).onHand).toBe("-2");
    expect((await query(owner, "list_activity", { entityId: saleId }))[0].details.stockOverride).toMatchObject([{ product: "Rice", inStock: "1", needed: "3", leaves: "-2" }]);
    // Stock recorded below zero is a mistake to fix, not a negative asset.
    expect((await summary()).stockValueNow.minor).toBe(0);
  });
});

describe("returns and refunds", () => {
  it("restores stock, profit and cash for the part that came back", async () => {
    const productId = await newProduct(owner);
    const { saleId } = await execute(owner, "record_sale", { items: [{ productId, quantity: "4" }], discount: "600", payment: cash });
    const [item] = (await sale(saleId)).items;
    const outcome = await execute(owner, "return_sale", { saleId, items: [{ saleItemId: item.id, quantity: "1" }], reason: "Wrong size", refund: cash });
    expect(outcome).toMatchObject({ total: { minor: 1350_00 }, refund: { minor: 1350_00 } });
    expect((await product(productId)).onHand).toBe("7");
    expect(await sale(saleId)).toMatchObject({ owed: { minor: 0 }, refunded: { minor: 1350_00 }, items: [{ returned: "1", returnable: "3" }] });
    expect(await summary()).toMatchObject({
      grossSales: { minor: 6000_00 }, discounts: { minor: 600_00 }, returns: { minor: 1350_00 }, revenue: { minor: 4050_00 },
      costOfGoods: { minor: 3000_00 }, grossProfit: { minor: 1050_00 }, refundsPaid: { minor: 1350_00 }, cashOut: { minor: 1350_00 }, expenses: { minor: 0 },
    });
    await expect(submit(owner, "return_sale", { saleId, items: [{ saleItemId: item.id, quantity: "3.5" }], reason: "Too many" })).rejects.toThrow(/More is being returned/);
    await expect(submit(owner, "void_sale", { saleId, reason: "Mistake" })).rejects.toThrow(/Void that return first/);
  });

  it("takes an unpaid return off what is owed instead of handing out cash", async () => {
    const productId = await newProduct(owner);
    const customerId = await customer();
    const { saleId } = await execute(owner, "record_sale", { items: [{ productId, quantity: "3" }], customerId, payment: { method: "cash", amount: "2000" } });
    const [item] = (await sale(saleId)).items;
    const back = (quantity: string) => execute(owner, "return_sale", { saleId, items: [{ saleItemId: item.id, quantity }], reason: "Not needed" });
    expect((await back("1")).refund.minor).toBe(0);
    expect((await summary()).customersOweNow.minor).toBe(1000_00);
    expect((await back("1")).refund.minor).toBe(500_00);
    expect(await summary()).toMatchObject({ customersOweNow: { minor: 0 }, cashIn: { minor: 2000_00 }, cashOut: { minor: 500_00 } });
  });

  it("leaves unsellable goods out of stock and in the cost of the sale", async () => {
    const productId = await newProduct(owner);
    const { saleId } = await execute(owner, "record_sale", { items: [{ productId, quantity: "1" }], payment: cash });
    const [item] = (await sale(saleId)).items;
    await execute(owner, "return_sale", { saleId, items: [{ saleItemId: item.id, quantity: "1", restock: false }], reason: "Torn" });
    expect((await product(productId)).onHand).toBe("9");
    expect(await summary()).toMatchObject({ revenue: { minor: 0 }, costOfGoods: { minor: 1000_00 }, grossProfit: { minor: -1000_00 } });
  });

  it("can be voided, which puts everything back as it was", async () => {
    const productId = await newProduct(owner);
    const { saleId } = await execute(owner, "record_sale", { items: [{ productId, quantity: "2" }], payment: cash });
    const before = await summary();
    const [item] = (await sale(saleId)).items;
    const { returnId } = await execute(owner, "return_sale", { saleId, items: [{ saleItemId: item.id, quantity: "2" }], reason: "Wrong shop" });
    await execute(owner, "void_return", { returnId, reason: "Never came back" });
    expect(await summary()).toEqual(before);
    expect((await product(productId)).onHand).toBe("8");
    await expect(submit(owner, "void_return", { returnId, reason: "Again" })).rejects.toThrow(/already voided/);
  });

  it("asks the owner, and refuses if the sale changed while waiting", async () => {
    const staff = await addMember(owner, "staff");
    const productId = await newProduct(owner);
    const { saleId } = await execute(owner, "record_sale", { items: [{ productId, quantity: "2" }], payment: cash });
    const [item] = (await sale(saleId)).items;
    const ask = () => submit(staff, "return_sale", { saleId, items: [{ saleItemId: item.id, quantity: "1" }], reason: "Changed mind" });
    const [first, second] = [await ask(), await submit(staff, "return_sale", { saleId, items: [{ saleItemId: item.id, quantity: "2" }], reason: "Both" })];
    expect(first).toMatchObject({ status: "pending_approval", level: "owner" });
    expect((await product(productId)).onHand).toBe("8");
    await decide(owner, first, "approve");
    await expect(decide(owner, second, "approve")).rejects.toThrow(/More is being returned/);
    expect((await product(productId)).onHand).toBe("9");
  });
});

describe("repeated requests", () => {
  it.each([
    ["record_sale_payment", async (ids: any) => ({ saleId: ids.saleId, amount: "100", method: "cash" })],
    ["return_sale", async (ids: any) => ({ saleId: ids.saleId, items: [{ saleItemId: (await sale(ids.saleId)).items[0].id, quantity: "1" }], reason: "Faulty" })],
    ["receive_stock", async (ids: any) => ({ items: [{ productId: ids.productId, quantity: "5" }], payment: cash })],
    ["record_expense", async () => ({ category: "rent", description: "Shop", amount: "50", method: "cash" })],
    ["record_stock_loss", async (ids: any) => ({ productId: ids.productId, quantity: "1", reason: "Expired" })],
  ])("runs %s once however often it is sent", async (name, make) => {
    const productId = await newProduct(owner);
    const { saleId } = await execute(owner, "record_sale", { items: [{ productId, quantity: "2" }], customerId: await customer(), payment: { method: "cash", amount: "1" } });
    const input = await make({ productId, saleId });
    const key = randomUUID();
    const outcomes = await Promise.all([submit(owner, name, input, key), submit(owner, name, input, key), submit(owner, name, input, key)]);
    const once = [await summary(), (await query(owner, "list_transactions")).total, (await product(productId)).onHand];
    expect(outcomes[1]).toEqual(outcomes[0]);
    expect(await submit(owner, name, input, key)).toEqual(outcomes[0]);
    expect([await summary(), (await query(owner, "list_transactions")).total, (await product(productId)).onHand]).toEqual(once);
    // sale + first payment + (one entry, or two when money moves with it)
    expect(once[1]).toBe({ return_sale: 3, receive_stock: 4 }[name] ?? 3);
  });

  it("cannot overpay a sale with two different payments at the same moment", async () => {
    const productId = await newProduct(owner);
    const { saleId } = await execute(owner, "record_sale", { items: [{ productId, quantity: "1" }], customerId: await customer() });
    const pay = () => submit(owner, "record_sale_payment", { saleId, amount: "1000", method: "cash" });
    expect((await Promise.allSettled([pay(), pay()])).filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect((await sale(saleId)).owed.minor).toBe(500_00);
  });
});

describe("stock", () => {
  it("averages cost as deliveries arrive, and values the shelf with it", async () => {
    const productId = await newProduct(owner); // 10 at 1000
    await execute(owner, "receive_stock", { items: [{ productId, quantity: "10", unitCost: "1300" }], payment: { method: "transfer" }, reference: "INV-9" });
    expect(await product(productId)).toMatchObject({ onHand: "20", cost: { minor: 1150_00 }, value: { minor: 23_000_00 } });
    await execute(owner, "record_sale", { items: [{ productId, quantity: "4" }], payment: cash });
    expect(await summary()).toMatchObject({ costOfGoods: { minor: 4600_00 }, grossProfit: { minor: 1400_00 }, stockValueNow: { minor: 18_400_00 }, expenses: { minor: 0 }, cashOut: { minor: 13_000_00 } });
  });

  it("reverses a delivery, but not once its goods are sold", async () => {
    const productId = await newProduct(owner, { openingStock: "0" });
    const { purchaseId } = await execute(owner, "receive_stock", { items: [{ productId, quantity: "5" }], payment: cash });
    const { saleId } = await execute(owner, "record_sale", { items: [{ productId, quantity: "1" }], payment: cash });
    await expect(submit(owner, "void_purchase", { purchaseId, reason: "Wrong" })).rejects.toThrow(/Not enough Rice/);
    await execute(owner, "void_sale", { saleId, reason: "Wrong" });
    await execute(owner, "void_purchase", { purchaseId, reason: "Wrong" });
    expect(await summary()).toMatchObject({ cashIn: { minor: 0 }, cashOut: { minor: 0 }, stockValueNow: { minor: 0 } });
  });

  it("counts written-off goods against the surplus, and count corrections separately", async () => {
    const productId = await newProduct(owner);
    const { movementId } = await execute(owner, "record_stock_loss", { productId, quantity: "2", reason: "Flooded" });
    await expect(submit(owner, "record_stock_loss", { productId, quantity: "9", reason: "Flooded" })).rejects.toThrow(/Not enough/);
    await execute(owner, "adjust_stock", { productId, countedQuantity: "9", reason: "Recounted" });
    expect(await summary()).toMatchObject({ stockWrittenOff: { minor: 2000_00 }, netProfit: { minor: -2000_00 }, stockCountCorrections: { minor: 1000_00 } });
    await execute(owner, "reverse_stock_loss", { movementId, reason: "Dried out" });
    await expect(submit(owner, "reverse_stock_loss", { movementId, reason: "Again" })).rejects.toThrow(/already put back/);
    expect(await summary()).toMatchObject({ stockWrittenOff: { minor: 0 }, netProfit: { minor: 0 } });
    const { rows } = await query(owner, "list_stock_movements", { productId });
    expect(rows.map((row: any) => [row.kind, row.change, row.after, row.reason])).toEqual([
      ["correction", "+2", "11", "Dried out"], ["adjustment", "+1", "9", "Recounted"], ["damage", "-2", "8", "Flooded"], ["opening", "+10", "10", "Opening stock"],
    ]);
  });

  it("searches, filters, sorts, pages and edits the catalogue", async () => {
    const { categoryId } = await execute(owner, "save_product_category", { name: "Grains" });
    const rice = await newProduct(owner, { sku: "RC-1", barcode: "615", categoryId, reorderLevel: "20" });
    const beans = await newProduct(owner, { name: "Beans", salePrice: "900" });
    await newProduct(owner, { name: "Oil", openingStock: "0" });
    const find = async (input: object) => (await query(owner, "product_catalogue", input)).rows.map((row: any) => row.name);
    expect(await find({})).toEqual(["Beans", "Oil", "Rice"]);
    expect([await find({ search: "rc-1" }), await find({ search: "615" }), await find({ category: categoryId }), await find({ category: "none" })]).toEqual([["Rice"], ["Rice"], ["Rice"], ["Beans", "Oil"]]);
    expect([await find({ stock: "out" }), await find({ stock: "low" }), await find({ sort: "price" }), await find({ pageSize: 2, page: 2 })]).toEqual([["Oil"], ["Oil", "Rice"], ["Oil", "Rice", "Beans"], ["Rice"]]);
    await expect(submit(owner, "create_product", { name: "Other", sku: "RC-1", salePrice: "1", costPrice: "1" })).rejects.toThrow(/already used by Rice/);
    await execute(owner, "update_product", { productId: rice, salePrice: "1600", barcode: "", description: "Long grain" });
    expect(await product(rice)).toMatchObject({ price: { minor: 1600_00 }, barcode: null, description: "Long grain", sku: "RC-1" });
    await expect(submit(owner, "update_product", { productId: rice, salePrice: "1600" })).rejects.toThrow(/Nothing would change/);
    await execute(owner, "update_products", { productIds: [rice, beans], active: false });
    expect([await find({}), await find({ status: "inactive" })]).toEqual([["Oil"], ["Beans", "Rice"]]);
    await expect(submit(owner, "record_sale", { items: [{ productId: rice, quantity: "1" }], payment: cash })).rejects.toThrow(/no longer active/);
    // Inactive stock is still on the shelf, so it still has a value.
    expect((await query(owner, "stock_overview"))).toMatchObject({ products: 1, inactive: 2, out: 1, valueAtCost: { minor: 20_000_00 } });
  });

  it("accepts only real pictures", async () => {
    const productId = await newProduct(owner);
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
    await expect(submit(owner, "set_product_image", { productId, image: Buffer.from("<svg onload=alert(1)>").toString("base64") })).rejects.toThrow(/JPEG, PNG or WebP/);
    await execute(owner, "set_product_image", { productId, image: png.toString("base64") });
    expect((await product(productId)).imageId).toEqual(expect.any(String));
    await execute(owner, "set_product_image", { productId, image: null });
    expect((await product(productId)).imageId).toBeNull();
  });
});

describe("expenses, accounts and suppliers", () => {
  it("moves money between accounts without calling it income or an expense", async () => {
    const [till, bank] = [await account("Cash"), await account("Bank")];
    await execute(owner, "update_account", { accountId: till.id, openingBalance: "5000" });
    await execute(owner, "transfer_money", { fromAccountId: till.id, toAccountId: bank.id, amount: "3000" });
    expect(await account("Cash")).toMatchObject({ balance: { minor: 2000_00 }, transfersOut: { minor: 3000_00 }, moneyOut: { minor: 0 } });
    expect(await account("Bank")).toMatchObject({ balance: { minor: 3000_00 }, transfersIn: { minor: 3000_00 }, moneyIn: { minor: 0 } });
    expect(await summary()).toMatchObject({ revenue: { minor: 0 }, expenses: { minor: 0 }, cashIn: { minor: 0 }, cashOut: { minor: 0 }, cashHeldNow: { minor: 5000_00 } });
    await expect(submit(owner, "transfer_money", { fromAccountId: bank.id, toAccountId: bank.id, amount: "1" })).rejects.toThrow(/two different/);
    await expect(submit(owner, "update_account", { accountId: bank.id, closed: true })).rejects.toThrow(/still shows ₦3,000.00/);
  });

  it("works out balances from opening balance, sales, refunds, expenses and suppliers", async () => {
    const { accountId } = await execute(owner, "create_account", { name: "POS", kind: "bank", openingBalance: "100" });
    const productId = await newProduct(owner);
    const { saleId } = await execute(owner, "record_sale", { items: [{ productId, quantity: "2" }], payment: { method: "card", accountId } });
    const [item] = (await sale(saleId)).items;
    await execute(owner, "return_sale", { saleId, items: [{ saleItemId: item.id, quantity: "1" }], reason: "Faulty", refund: { method: "card", accountId } });
    await execute(owner, "record_expense", { category: "packaging", description: "Bags", amount: "200", method: "card", accountId });
    const { expenseId } = await execute(owner, "record_expense", { category: "rent", description: "Rent", amount: "999", method: "card", accountId });
    await execute(owner, "void_expense", { expenseId, reason: "Wrong month" });
    expect(await account("POS")).toMatchObject({ openingBalance: { minor: 100_00 }, moneyIn: { minor: 3000_00 }, moneyOut: { minor: 1700_00 }, balance: { minor: 1400_00 } });
    expect((await query(owner, "list_transactions", { accountId, status: "recorded" })).total).toBe(3);
    expect(await account("Cash")).toMatchObject({ balance: { minor: 0 } });
  });

  it("keeps expense details, and the business's own categories", async () => {
    const { category } = await execute(owner, "create_expense_category", { name: "Generator diesel" });
    const supplierId = await supplier("Station");
    const { expenseId } = await execute(owner, "record_expense", { category, description: "Diesel", amount: "80", method: "cash", supplierId, documentRef: "R-77", notes: "20 litres" });
    const { facts } = await query(owner, "get_transaction", { type: "expense", id: expenseId });
    expect(Object.fromEntries(facts.map((fact: any) => [fact.label, fact.value]))).toMatchObject({ Category: "Generator diesel", "Paid to": "Station", "Receipt or bill": "R-77", Notes: "20 litres", "Paid from": "Cash" });
    await expect(submit(owner, "create_expense_category", { name: "generator DIESEL" })).rejects.toThrow(/already a category/);
    await execute(owner, "update_expense_category", { category, hidden: true });
    await expect(submit(owner, "record_expense", { category, description: "Diesel", amount: "80", method: "cash" })).rejects.toThrow(/Use one of: .*rent/);
    expect((await summary()).expensesByCategory).toEqual([{ category: "Generator diesel", total: { minor: 80_00, display: "₦80.00" } }]);
  });

  it("counts supplier money once: as stock when it arrives and cash when it is paid, never as an expense", async () => {
    const productId = await newProduct(owner, { openingStock: "0" });
    const supplierId = await supplier();
    await expect(submit(owner, "receive_stock", { items: [{ productId, quantity: "4" }] })).rejects.toThrow(/Choose the supplier/);
    const { purchaseId } = await execute(owner, "receive_stock", { items: [{ productId, quantity: "4" }], supplierId, payment: { method: "cash", amount: "1000" } });
    expect(await summary()).toMatchObject({ suppliersOwedNow: { minor: 3000_00 }, cashOut: { minor: 1000_00 }, expenses: { minor: 0 }, netProfit: { minor: 0 } });
    const { paymentId } = await execute(owner, "pay_supplier", { supplierId, amount: "3500", method: "transfer" });
    expect(await query(owner, "get_purchase", { purchaseId })).toMatchObject({ owed: { minor: 0 }, paid: { minor: 4000_00 } });
    expect(await summary()).toMatchObject({ suppliersOwedNow: { minor: 0 }, suppliersPaid: { minor: 4500_00 }, expenses: { minor: 0 }, netProfit: { minor: 0 } });
    // The 500 paid in advance goes towards the next delivery.
    const next = await execute(owner, "receive_stock", { items: [{ productId, quantity: "1" }], supplierId });
    expect((await query(owner, "get_purchase", { purchaseId: next.purchaseId })).owed.minor).toBe(500_00);
    await execute(owner, "void_payment", { paymentId, reason: "Not sent" });
    expect((await summary()).suppliersOwedNow.minor).toBe(4000_00);
  });
});

describe("transaction ledger", () => {
  it("finds every kind of record by text, type, status, method and date", async () => {
    const productId = await newProduct(owner);
    const customerId = await customer("Bola");
    const [till, bank] = [await account("Cash"), await account("Bank")];
    const { saleId } = await execute(owner, "record_sale", { items: [{ productId, quantity: "2" }], customerId, payment: { method: "card", amount: "1000" }, occurredOn: day(3), reference: "INV-100%" });
    await execute(owner, "record_expense", { category: "transport", description: "Fuel", amount: "20", method: "cash", occurredOn: day(1) });
    await execute(owner, "transfer_money", { fromAccountId: till.id, toAccountId: bank.id, amount: "10" });
    await execute(owner, "receive_stock", { items: [{ productId, quantity: "1" }], supplierId: await supplier("Mill") });
    await execute(owner, "record_stock_loss", { productId, quantity: "1", reason: "Rats" });
    const [item] = (await sale(saleId)).items;
    await execute(owner, "return_sale", { saleId, items: [{ saleItemId: item.id, quantity: "2" }], reason: "Mouldy" });
    const find = async (input: object) => (await query(owner, "list_transactions", input)).rows.map((row: any) => row.type).sort();
    expect(await find({})).toEqual(["expense", "payment", "purchase", "refund", "return", "sale", "stock_loss", "transfer"]);
    expect(await find({ search: "100%" })).toEqual(["sale"]);
    expect(await find({ search: "bola" })).toEqual(["payment", "refund", "return", "sale"]);
    expect(await find({ types: ["expense", "transfer"] })).toEqual(["expense", "transfer"]);
    expect(await find({ status: "owing" })).toEqual(["purchase"]);
    expect(await find({ method: "card" })).toEqual(["payment", "sale"]);
    expect(await find({ from: day(3), to: day(1) })).toEqual(["expense", "payment", "sale"]);
    const page = await query(owner, "list_transactions", { sort: "largest", pageSize: 3, page: 2 });
    expect(page).toMatchObject({ total: 8, page: 2 });
    expect(page.rows).toHaveLength(3);
    expect(await query(owner, "list_transactions", { page: 9 })).toMatchObject({ rows: [], total: 8 });
    const flows = (await query(owner, "list_transactions")).rows.map((row: any) => [row.type, row.flow]);
    expect(Object.fromEntries(flows)).toMatchObject({ sale: "none", payment: "in", refund: "out", expense: "out", transfer: "none", purchase: "none" });
  });
});

describe("who can do what", () => {
  it("keeps costs, expenses, suppliers and balances from staff", async () => {
    const staff = await addMember(owner, "staff");
    const productId = await newProduct(owner);
    await execute(owner, "record_expense", { category: "rent", description: "Rent", amount: "100", method: "cash" });
    const { saleId } = await execute(staff, "record_sale", { items: [{ productId, quantity: "1" }], payment: cash });
    expect((await query(staff, "list_transactions")).rows.map((row: any) => row.type).sort()).toEqual(["payment", "sale"]);
    expect((await query(staff, "list_transactions", { types: ["expense"] })).total).toBe(0);
    expect(await product(productId, staff)).not.toHaveProperty("cost");
    expect(await sale(saleId, staff)).not.toHaveProperty("profit");
    expect((await query(staff, "list_accounts"))[0]).not.toHaveProperty("balance");
    expect((await query(staff, "list_stock_movements")).rows[0]).not.toHaveProperty("value");
    for (const name of ["business_summary", "list_suppliers", "list_purchases", "list_expenses"]) await expect(query(staff, name, name === "list_suppliers" || name === "list_purchases" ? {} : everything)).rejects.toThrow(/manager role/);
    for (const name of ["transfer_money", "update_product", "receive_stock", "pay_supplier"]) await expect(submit(staff, name, {})).rejects.toThrow(/manager role/);
    const manager = await addMember(owner, "manager");
    await expect(submit(manager, "create_tax_rate", { name: "VAT", rate: "5" })).rejects.toThrow(/owner role/);
  });

  it("sends a manager's sensitive changes to the owner", async () => {
    const manager = await addMember(owner, "manager");
    const productId = await newProduct(owner);
    const till = await account("Cash");
    for (const [name, input] of [
      ["update_product", { productId, costPrice: "1" }],
      ["update_account", { accountId: till.id, openingBalance: "1000000" }],
      ["record_stock_loss", { productId, quantity: "1", reason: "Broken" }],
      ["receive_stock", { items: [{ productId, quantity: "100" }], payment: cash }],
    ] as const) {
      expect(await submit(manager, name, input), name).toMatchObject({ status: "pending_approval", level: "owner" });
    }
    expect((await submit(manager, "update_product", { productId, salePrice: "1700" })).status).toBe("executed");
  });

  it("never reaches another business's records", async () => {
    const other = await newBusiness("Other");
    const productId = await newProduct(other);
    const customerId = await customer("Theirs", other);
    const supplierId = await supplier("Theirs", other);
    const { saleId } = await execute(other, "record_sale", { items: [{ productId, quantity: "1" }], customerId });
    const { purchaseId } = await execute(other, "receive_stock", { items: [{ productId, quantity: "1" }], supplierId });
    const { expenseId } = await execute(other, "record_expense", { category: "rent", description: "Rent", amount: "5", method: "cash" });
    const theirs = await account("Cash", other);
    const mine = await account("Cash");
    expect((await query(owner, "list_transactions")).total + (await query(owner, "product_catalogue")).total + (await query(owner, "list_stock_movements")).total).toBe(0);
    expect(await query(owner, "list_accounts")).toHaveLength(2);
    expect(await summary()).toMatchObject({ customersOweNow: { minor: 0 }, suppliersOwedNow: { minor: 0 }, stockValueNow: { minor: 0 }, cashHeldNow: { minor: 0 } });
    for (const [name, input] of [["get_sale", { saleId }], ["get_product", { productId }], ["get_purchase", { purchaseId }], ["get_transaction", { type: "expense", id: expenseId }]] as const) {
      await expect(query(owner, name, input), name).rejects.toThrow(/not found/);
    }
    for (const [name, input] of [
      ["record_sale_payment", { saleId, method: "cash" }],
      ["return_sale", { saleId, items: [{ saleItemId: saleId, quantity: "1" }], reason: "Theft" }],
      ["update_product", { productId, name: "Mine" }],
      ["record_stock_loss", { productId, quantity: "1", reason: "Theft" }],
      ["pay_supplier", { supplierId, amount: "1", method: "cash" }],
      ["void_purchase", { purchaseId, reason: "Theft" }],
      ["void_expense", { expenseId, reason: "Theft" }],
      ["transfer_money", { fromAccountId: mine.id, toAccountId: theirs.id, amount: "1" }],
      ["record_expense", { category: "rent", description: "Rent", amount: "5", method: "cash", accountId: theirs.id }],
    ] as const) {
      await expect(submit(owner, name, input), name).rejects.toThrow(/not found/i);
    }
  });
});

describe("the books", () => {
  it("still tie together after a long random run of trading", async () => {
    let seed = 20261228;
    const random = (limit: number) => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return Math.floor((seed / 2_147_483_648) * limit);
    };
    const pick = <T>(list: readonly T[]) => list[random(list.length)]!;
    const amount = (limit: number) => `${1 + random(limit)}.${String(random(100)).padStart(2, "0")}`;
    await execute(owner, "create_tax_rate", { name: "VAT", rate: "7.5" });
    const goods = [await newProduct(owner), await newProduct(owner, { name: "Oil", salePrice: "733.33", costPrice: "411.17", openingStock: "50.5" })];
    const people = [await customer("Ada"), await customer("Bola")];
    const mills = [await supplier("Mill"), await supplier("Press")];
    const [till, bank] = [await account("Cash"), await account("Bank")];
    const saleIds: string[] = [];
    let done = 0;
    const attempt = async (name: string, input: object) => {
      const outcome = await submit(owner, name, input).catch((error: Error) => {
        // Refusals are part of trading. Anything that is not a plain refusal is a bug.
        if (error.constructor.name !== "AppError") throw error;
      });
      if (outcome?.status === "executed") {
        done++;
        return outcome.result as any;
      }
    };
    const method = () => pick(["cash", "transfer", "card"]);
    for (let step = 0; step < 90; step++) {
      const occurredOn = day(random(30));
      switch (random(10)) {
        case 0: case 1: case 2: {
          const made = await attempt("record_sale", {
            items: [{ productId: pick(goods), quantity: `${1 + random(4)}.${random(2) * 5}` }, { productId: pick(goods), quantity: "1" }],
            customerId: pick(people), occurredOn, discount: random(2) ? amount(300) : undefined, payment: random(3) ? { method: method(), amount: amount(900) } : undefined,
          });
          if (made) saleIds.push(made.saleId);
          break;
        }
        case 3: await attempt("receive_stock", { supplierId: pick(mills), occurredOn, items: [{ productId: pick(goods), quantity: `${5 + random(20)}`, unitCost: amount(1200) }], payment: random(2) ? { method: method(), amount: amount(900) } : undefined }); break;
        case 4: await attempt("record_customer_payment", { customerId: pick(people), amount: amount(3000), method: method(), occurredOn }); break;
        case 5: await attempt("pay_supplier", { supplierId: pick(mills), amount: amount(5000), method: method(), occurredOn }); break;
        case 6: if (saleIds.length) await attempt("return_sale", { saleId: pick(saleIds).toString(), items: [{ saleItemId: (await sale(pick(saleIds))).items[0].id, quantity: "0.5" }], reason: "Returned" }); break;
        case 7: if (saleIds.length) {
          const chosen = await sale(pick(saleIds));
          await attempt("return_sale", { saleId: chosen.id, items: [{ saleItemId: chosen.items[1].id, quantity: "0.5" }], reason: "Returned", refund: { method: method() } });
          if (random(2) && chosen.returns[0]) await attempt("void_return", { returnId: chosen.returns[0].id, reason: "Mistake" });
          break;
        } break;
        case 8: {
          const chosen = saleIds.length ? await sale(pick(saleIds)) : null;
          if (chosen && random(2)) await attempt("void_sale", { saleId: chosen.id, reason: "Mistake" });
          else if (chosen?.payments[0]) await attempt("void_payment", { paymentId: pick<any>(chosen.payments).id, reason: "Mistake" });
          break;
        }
        case 9:
          await attempt("record_expense", { category: "transport", description: "Fuel", amount: amount(100), method: method(), occurredOn });
          await attempt("transfer_money", { fromAccountId: till.id, toAccountId: bank.id, amount: amount(100), occurredOn });
      }
    }
    expect(done).toBeGreaterThan(50);

    const total = (list: any[], field: string) => list.reduce((sum, row) => sum + row[field].minor, 0);
    const period = { from: day(40), to: day(0) };
    const totals = await summary();
    const days = await query(owner, "daily_totals", period);
    for (const field of ["revenue", "cashIn", "cashOut"]) expect(total(days, field), field).toBe(totals[field].minor);

    const accounts = await query(owner, "list_accounts");
    expect(total(accounts, "balance")).toBe(totals.netCash.minor);
    expect(totals.cashHeldNow.minor).toBe(totals.netCash.minor);

    // Each customer's balance is what their sales still owe, less any credit waiting. Never both at once.
    for (const person of await query(owner, "list_customers")) {
      const open = total(await query(owner, "list_sales", { ...everything, customerId: person.id, limit: 100 }), "owed");
      if (person.balance.minor >= 0) expect(person.balance.minor, person.name).toBe(open);
      else expect(open, person.name).toBe(0);
    }
    for (const mill of await query(owner, "list_suppliers")) {
      const open = total(await query(owner, "list_purchases", { supplierId: mill.id, limit: 100 }), "owed");
      expect(Math.max(mill.weOwe.minor, 0), mill.name).toBe(open);
    }
    // The ledger's cash entries come to the same money as the summary.
    const { rows } = await query(owner, "list_transactions", { pageSize: 200 });
    const flow = (way: string) => total(rows.filter((row: any) => row.flow === way && row.status !== "voided"), "amount");
    expect([flow("in"), flow("out")]).toEqual([totals.cashIn.minor, totals.cashOut.minor]);
    expect(totals.revenue.minor).toBe(totals.grossSales.minor - totals.discounts.minor - totals.returns.minor);
    // The stock on the page is the last balance in its ledger.
    for (const productId of goods) {
      expect((await product(productId)).onHand).toBe((await query(owner, "list_stock_movements", { productId, pageSize: 1 })).rows[0].after);
    }
  });
});
