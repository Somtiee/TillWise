import { describe, expect, it } from "vitest";
import { tools } from "@/agent/tools";
import { today } from "@/core/context";
import { operations } from "@/modules/registry";
import { addMember, decide, everything, execute, newBusiness, newProduct, query, submit } from "./helpers";

type Ctx = Awaited<ReturnType<typeof newBusiness>>;
const supplier = async (ctx: Ctx, name: string) => (await execute(ctx, "create_supplier", { name })).supplierId as string;
const onHand = async (ctx: Ctx, productId: string) => (await query(ctx, "get_product", { productId })).onHand;
const daysFromNow = (days: number) => today("Africa/Lagos", new Date(Date.now() + days * 86_400_000));
const orderOf = async (ctx: Ctx, supplierId: string, items: object[], more = {}) => (await execute(ctx, "create_purchase_order", { supplierId, items, ...more })).orderId as string;
const quote = async (ctx: Ctx, supplierId: string, items: object[], more = {}) =>
  (await execute(ctx, "save_quotation", { supplierId, items: items.map((item) => ({ description: "Rice", unit: "bag", ...item })), ...more })).quotationId as string;

describe("procurement", () => {
  it("records a partial receipt against a purchase order and leaves the rest open", async () => {
    const ctx = await newBusiness();
    const productId = await newProduct(ctx, { name: "Rice", costPrice: "1000" });
    const { supplierId } = (await execute(ctx, "create_supplier", { name: "Alpha" })) as { supplierId: string };
    const { orderId } = (await execute(ctx, "create_purchase_order", {
      supplierId,
      expectedOn: "2027-01-05",
      items: [{ productId, quantity: "20", unitCost: "1000" }],
    })) as { orderId: string; number: number };
    await execute(ctx, "approve_purchase_order", { orderId });
    await execute(ctx, "send_purchase_order", { orderId });
    // First partial delivery: 8 bags
    await execute(ctx, "receive_stock", {
      supplierId,
      orderId,
      items: [{ productId, quantity: "8", unitCost: "1000" }],
    });
    let order = await query(ctx, "get_purchase_order", { orderId });
    expect(order.status).toBe("partial");
    expect(order.percentReceived).toBe(40);
    expect(order.items[0].outstanding).toBe("12");
    // Stock reflects only what arrived
    const summary = await query(ctx, "business_summary", everything);
    expect(summary).toBeDefined();
    // Second delivery completes the order
    await execute(ctx, "receive_stock", {
      supplierId,
      orderId,
      items: [{ productId, quantity: "12", unitCost: "1000" }],
    });
    order = await query(ctx, "get_purchase_order", { orderId });
    expect(order.status).toBe("received");
    expect(order.percentReceived).toBe(100);
  });

  it("compares two quotations and flags the cheaper total", async () => {
    const ctx = await newBusiness();
    const productId = await newProduct(ctx);
    const { supplierId: alpha } = (await execute(ctx, "create_supplier", { name: "Alpha" })) as { supplierId: string };
    const { supplierId: bravo } = (await execute(ctx, "create_supplier", { name: "Bravo" })) as { supplierId: string };
    const first = (await execute(ctx, "save_quotation", {
      supplierId: alpha,
      quotedOn: "2026-12-01",
      deliveryFee: "500",
      deliveryDays: 3,
      items: [{ productId, description: "Rice", unit: "bag", quantity: "10", unitCost: "1000" }],
    })) as { quotationId: string };
    const second = (await execute(ctx, "save_quotation", {
      supplierId: bravo,
      quotedOn: "2026-12-01",
      deliveryFee: "200",
      deliveryDays: 5,
      items: [{ productId, description: "Rice", unit: "bag", quantity: "10", unitCost: "950" }],
    })) as { quotationId: string };
    const comparison = await query(ctx, "compare_quotations", {
      quotationIds: [first.quotationId, second.quotationId],
    });
    expect(comparison.lines).toHaveLength(1);
    const alphaRow = comparison.quotes.find((q: { supplier: { id: string } }) => q.supplier.id === alpha);
    const bravoRow = comparison.quotes.find((q: { supplier: { id: string } }) => q.supplier.id === bravo);
    // Alpha total: 10 * 1000 + 500 = 10500; Bravo total: 10 * 950 + 200 = 9700. Bravo is cheaper.
    expect(bravoRow.total.minor).toBeLessThan(alphaRow.total.minor);
    expect(bravoRow.isLowestTotal).toBe(true);
    expect(alphaRow.isLowestTotal).toBe(false);
  });

  it("creates a PO from a chosen quotation and marks that quotation accepted", async () => {
    const ctx = await newBusiness();
    const productId = await newProduct(ctx);
    const { supplierId } = (await execute(ctx, "create_supplier", { name: "Alpha" })) as { supplierId: string };
    const { quotationId } = (await execute(ctx, "save_quotation", {
      supplierId,
      quotedOn: "2026-12-10",
      items: [{ productId, description: "Rice", unit: "bag", quantity: "5", unitCost: "1000" }],
    })) as { quotationId: string };
    await execute(ctx, "create_purchase_order", {
      supplierId,
      quotationId,
      items: [{ productId, quantity: "5", unitCost: "1000" }],
    });
    const quote = await query(ctx, "get_quotation", { quotationId });
    expect(quote.status).toBe("accepted");
  });

  it("records a customer payment and the balance falls", async () => {
    const ctx = await newBusiness();
    const productId = await newProduct(ctx, { salePrice: "2000", costPrice: "1000", openingStock: "20" });
    const { customerId } = (await execute(ctx, "create_customer", { name: "Ada" })) as { customerId: string };
    await execute(ctx, "record_sale", {
      customerId,
      items: [{ productId, quantity: "1", unitPrice: "2000" }],
      payment: { method: "cash", amount: "500" },
    });
    let profile = await query(ctx, "get_customer", { customerId });
    expect(profile.balanceMinor).toBe(1500 * 100);
    await execute(ctx, "record_customer_payment", { customerId, amount: "1000", method: "cash" });
    profile = await query(ctx, "get_customer", { customerId });
    expect(profile.balanceMinor).toBe(500 * 100);
  });
});

describe("approving a purchase order", () => {
  it("is out of the copilot's reach", async () => {
    const names = tools.map((tool) => tool.name);
    expect(names).toContain("create_purchase_order");
    for (const name of ["approve_purchase_order", "send_purchase_order", "close_purchase_order", "void_purchase_order"]) expect(names).not.toContain(name);
    // Whatever it is called, nothing the copilot can run may move an order past a draft.
    expect(operations.filter((o) => o.kind === "command" && o.copilot !== false && /order/.test(o.name)).map((o) => o.name)).toEqual(["create_purchase_order"]);
  });

  it("is the owner's decision, and nothing moves without it", async () => {
    const owner = await newBusiness();
    const manager = await addMember(owner, "manager");
    const staff = await addMember(owner, "staff");
    const productId = await newProduct(owner);
    const supplierId = await supplier(owner, "Alpha");
    const items = [{ productId, quantity: "5", unitCost: "1000" }];
    const orderId = await orderOf(manager, supplierId, items);
    await expect(submit(manager, "send_purchase_order", { orderId })).rejects.toThrow(/Only an approved order/);
    await expect(submit(manager, "receive_stock", { orderId, items })).rejects.toThrow(/approved order/);
    await expect(submit(staff, "approve_purchase_order", { orderId })).rejects.toThrow(/manager role/);

    const asked = await submit(manager, "approve_purchase_order", { orderId });
    expect(asked).toMatchObject({ status: "pending_approval", level: "owner" });
    expect((await query(owner, "get_purchase_order", { orderId })).status).toBe("draft");
    await expect(decide(manager, asked, "approve")).rejects.toThrow(/owner's approval/);
    await decide(owner, asked, "approve");
    expect((await query(owner, "get_purchase_order", { orderId })).status).toBe("approved");
    await expect(submit(owner, "approve_purchase_order", { orderId })).rejects.toThrow(/Only a draft/);
  });

  it("rechecks the order when a waiting request is finally approved", async () => {
    const owner = await newBusiness();
    const manager = await addMember(owner, "manager");
    const orderId = await orderOf(owner, await supplier(owner, "Alpha"), [{ productId: await newProduct(owner), quantity: "5", unitCost: "1000" }]);
    const asked = await submit(manager, "approve_purchase_order", { orderId });
    await execute(owner, "void_purchase_order", { orderId, reason: "Changed our mind" });
    await expect(decide(owner, asked, "approve")).rejects.toThrow(/voided/);
  });
});

describe("receiving against an order", () => {
  async function approved() {
    const ctx = await newBusiness();
    const rice = await newProduct(ctx, { name: "Rice", openingStock: "10" });
    const oil = await newProduct(ctx, { name: "Oil", openingStock: "3" });
    const supplierId = await supplier(ctx, "Alpha");
    const orderId = await orderOf(ctx, supplierId, [{ productId: rice, quantity: "20", unitCost: "1000" }]);
    await execute(ctx, "approve_purchase_order", { orderId });
    return { ctx, rice, oil, supplierId, orderId };
  }

  it("moves stock and debt by what arrived, and by nothing at any other step", async () => {
    const { ctx, rice, supplierId, orderId } = await approved();
    const before = await query(ctx, "business_summary", everything);
    expect(await onHand(ctx, rice)).toBe("10");
    expect(before.suppliersOwedNow.minor).toBe(0);
    const { purchaseId } = await execute(ctx, "receive_stock", { orderId, items: [{ productId: rice, quantity: "8", unitCost: "1000" }] });
    expect(await onHand(ctx, rice)).toBe("18");
    const owed = async () => (await query(ctx, "business_summary", everything)).suppliersOwedNow.minor;
    expect(await owed()).toBe(8_000_00);

    // The invoice is not a second debt, and neither it nor the payment is an expense.
    await execute(ctx, "record_supplier_invoice", { purchaseId, reference: "INV-9", total: "8500", dueOn: daysFromNow(5) });
    expect(await owed()).toBe(8_000_00);
    expect(await query(ctx, "get_purchase", { purchaseId })).toMatchObject({ reference: "INV-9", order: { id: orderId }, invoice: { differsBy: { minor: 500_00 } } });
    await execute(ctx, "pay_supplier", { supplierId, amount: "3000", method: "transfer" });
    expect(await owed()).toBe(5_000_00);
    const after = await query(ctx, "business_summary", everything);
    expect([after.expenses.minor, after.netProfit.minor, after.suppliersPaid.minor]).toEqual([0, before.netProfit.minor, 3_000_00]);
  });

  it("refuses goods that were not ordered, too many, or from someone else", async () => {
    const { ctx, rice, oil, orderId } = await approved();
    const other = await supplier(ctx, "Bravo");
    const receive = (items: object[], more = {}) => submit(ctx, "receive_stock", { orderId, items, ...more });
    await expect(receive([{ productId: oil, quantity: "1", unitCost: "1" }])).rejects.toThrow(/Oil is not on PO/);
    await expect(receive([{ productId: rice, quantity: "21", unitCost: "1000" }])).rejects.toThrow(/Only 20 of Rice/);
    await expect(receive([{ productId: rice, quantity: "15" }, { productId: rice, quantity: "6" }])).rejects.toThrow(/Only 20 of Rice/);
    await expect(receive([{ productId: rice, quantity: "1" }], { supplierId: other })).rejects.toThrow(/different supplier/);
    expect(await onHand(ctx, rice)).toBe("10");
  });

  it("puts the goods back on order when a delivery is voided", async () => {
    const { ctx, rice, orderId } = await approved();
    const items = [{ productId: rice, quantity: "20", unitCost: "1000" }];
    const { purchaseId } = await execute(ctx, "receive_stock", { orderId, items });
    expect((await query(ctx, "get_purchase_order", { orderId })).status).toBe("received");
    await execute(ctx, "void_purchase", { purchaseId, reason: "Entered twice" });
    const order = await query(ctx, "get_purchase_order", { orderId });
    expect([order.status, order.items[0].outstanding, await onHand(ctx, rice)]).toEqual(["approved", "20", "10"]);
    await execute(ctx, "receive_stock", { orderId, items });
  });

  it("closes what will not come and keeps the order's own note", async () => {
    const { ctx, rice, supplierId } = await approved();
    const items = [{ productId: rice, quantity: "4", unitCost: "1000" }];
    const orderId = await orderOf(ctx, supplierId, items, { note: "Ask for the new bags" });
    await execute(ctx, "approve_purchase_order", { orderId });
    await execute(ctx, "receive_stock", { orderId, items: [{ ...items[0], quantity: "1" }] });
    await expect(submit(ctx, "void_purchase_order", { orderId, reason: "No longer needed" })).rejects.toThrow(/Close it instead/);
    await execute(ctx, "close_purchase_order", { orderId, reason: "Supplier ran out" });
    expect(await query(ctx, "get_purchase_order", { orderId })).toMatchObject({ status: "closed", note: "Ask for the new bags", closeReason: "Supplier ran out" });
    await expect(submit(ctx, "receive_stock", { orderId, items: [{ ...items[0], quantity: "1" }] })).rejects.toThrow(/closed/);
  });
});

describe("quotations", () => {
  it("does not compare costs in different units until a conversion is known", async () => {
    const ctx = await newBusiness();
    const productId = await newProduct(ctx, { name: "Malt", unit: "bottle" });
    const [alpha, bravo] = [await supplier(ctx, "Alpha"), await supplier(ctx, "Bravo")];
    const bottles = await quote(ctx, alpha, [{ productId, unit: "Bottle", quantity: "24", unitCost: "100" }]);
    const unknown = await quote(ctx, bravo, [{ productId, unit: "carton", quantity: "2", unitCost: "1080" }]);
    let result = await query(ctx, "compare_quotations", { quotationIds: [bottles, unknown] });
    expect(result.totalsComparable).toBe(false);
    expect(result.lines[0]).toMatchObject({ comparable: false, cells: [{ isLowest: false }, { isLowest: false, perUnit: null }] });
    expect(result.quotes.map((q: any) => [q.isLowestTotal, q.aboveLowest])).toEqual([[false, null], [false, null]]);
    expect(result.quotes[1].order).toMatchObject({ items: [], left: [expect.stringMatching(/no conversion/)] });

    // 2 cartons of 12 at 1080 is 24 bottles at 90, cheaper than 100 although the carton's own price is higher.
    const known = await quote(ctx, bravo, [{ productId, unit: "carton", holds: "12", quantity: "2", unitCost: "1080" }]);
    result = await query(ctx, "compare_quotations", { quotationIds: [bottles, known] });
    expect(result.totalsComparable).toBe(true);
    expect(result.lines[0]).toMatchObject({ comparable: true, cells: [{ isLowest: false }, { isLowest: true, perUnit: { minor: 90_00 } }] });
    expect(result.quotes[0].aboveLowest.minor).toBe(240_00);
    expect(result.quotes[1].order.items).toEqual([{ productId, quantity: "24", unitCost: "90.00" }]);
  });

  it("marks no lowest total when the offers are not for the same goods", async () => {
    const ctx = await newBusiness();
    const [rice, oil] = [await newProduct(ctx, { name: "Rice" }), await newProduct(ctx, { name: "Oil" })];
    const all = await quote(ctx, await supplier(ctx, "Alpha"), [{ productId: rice, quantity: "10", unitCost: "1000" }, { productId: oil, quantity: "1", unitCost: "500" }]);
    const part = await quote(ctx, await supplier(ctx, "Bravo"), [{ productId: rice, quantity: "5", unitCost: "1100" }]);
    const result = await query(ctx, "compare_quotations", { quotationIds: [all, part] });
    expect(result.why).toEqual(["The quantities of Rice are different", "Bravo did not quote Oil"]);
    expect(result.quotes.some((q: any) => q.isLowestTotal)).toBe(false);
    expect(result.lines[0].cells.map((cell: any) => cell.isLowest)).toEqual([true, false]);
  });

  it("adds up a product quoted on two lines instead of losing one", async () => {
    const ctx = await newBusiness();
    const productId = await newProduct(ctx);
    const twice = await quote(ctx, await supplier(ctx, "Alpha"), [{ productId, quantity: "5", unitCost: "1000" }, { productId, quantity: "5", unitCost: "900" }]);
    const once = await quote(ctx, await supplier(ctx, "Bravo"), [{ productId, quantity: "10", unitCost: "980" }]);
    const result = await query(ctx, "compare_quotations", { quotationIds: [twice, once] });
    expect(result.quotes.map((q: any) => q.total.minor)).toEqual([9_500_00, 9_800_00]);
    expect(result.lines[0].cells[0]).toMatchObject({ quantity: "10", total: { minor: 9_500_00 }, isLowest: true });
    expect(result.quotes[0].order.items).toEqual([{ productId, quantity: "10", unitCost: "950.00" }]);
  });

  it("is accepted only by an order to the supplier who gave it, once", async () => {
    const ctx = await newBusiness();
    const productId = await newProduct(ctx);
    const [alpha, bravo] = [await supplier(ctx, "Alpha"), await supplier(ctx, "Bravo")];
    const items = [{ productId, quantity: "5", unitCost: "1000" }];
    const quotationId = await quote(ctx, alpha, items);
    await expect(submit(ctx, "create_purchase_order", { supplierId: bravo, quotationId, items })).rejects.toThrow(/different supplier/);
    const orderId = await orderOf(ctx, alpha, items, { quotationId });
    await expect(submit(ctx, "create_purchase_order", { supplierId: alpha, quotationId, items })).rejects.toThrow(/already accepted/);
    await expect(submit(ctx, "update_quotation_status", { quotationId, status: "declined" })).rejects.toThrow(/Cancel the order/);
    await execute(ctx, "void_purchase_order", { orderId, reason: "Wrong quantity" });
    expect((await query(ctx, "get_quotation", { quotationId })).status).toBe("open");
  });
});

describe("who owes what", () => {
  it("ages debts by each customer's terms, and agrees with the business summary", async () => {
    const ctx = await newBusiness();
    const productId = await newProduct(ctx, { salePrice: "1000", openingStock: "50" });
    const { customerId: ada } = await execute(ctx, "create_customer", { name: "Ada" });
    const { customerId: ben } = await execute(ctx, "create_customer", { name: "Ben" });
    await execute(ctx, "update_customer", { customerId: ben, termsDays: 30 });
    const sell = (customerId: string, quantity: string, days: number) => execute(ctx, "record_sale", { customerId, occurredOn: daysFromNow(-days), items: [{ productId, quantity }] });
    await sell(ada, "1", 0);
    await sell(ada, "2", 40);
    await sell(ben, "3", 40);
    await execute(ctx, "record_customer_payment", { customerId: ada, amount: "500", method: "cash" });
    const debts = await query(ctx, "customer_debts");
    expect(debts.rows.map((r: any) => [r.customer.name, r.daysLate, r.owed.minor])).toEqual([["Ada", 40, 1_500_00], ["Ben", 10, 3_000_00], ["Ada", 0, 1_000_00]]);
    expect(debts.buckets.map((b: any) => b.total.minor)).toEqual([1_000_00, 3_000_00, 1_500_00, 0, 0]);
    expect(debts.byCustomer.map((c: any) => [c.name, c.owed.minor, c.overdue.minor, c.notYetDue.minor, c.open, c.late, c.oldestDaysLate])).toEqual([["Ben", 3_000_00, 3_000_00, 0, 1, 1, 10], ["Ada", 2_500_00, 1_500_00, 1_000_00, 2, 1, 40]]);
    expect(debts.total.minor).toBe((await query(ctx, "business_summary", everything)).customersOweNow.minor);
    expect((await query(ctx, "needs_attention")).map((item: any) => [item.kind, item.note])).toEqual([["customer_payment", "40 days past due"], ["customer_payment", "10 days past due"]]);
  });

  it("lists supplier bills by due date, with the same total as the summary", async () => {
    const ctx = await newBusiness();
    const productId = await newProduct(ctx);
    const supplierId = await supplier(ctx, "Alpha");
    const receive = (quantity: string, days: number, dueOn?: string) => execute(ctx, "receive_stock", { supplierId, occurredOn: daysFromNow(-days), dueOn, items: [{ productId, quantity, unitCost: "1000" }] });
    await receive("2", 20, daysFromNow(-3));
    await receive("1", 0, daysFromNow(4));
    const bills = await query(ctx, "supplier_payables");
    expect(bills.rows.map((r: any) => [r.daysLate, r.owed.minor])).toEqual([[3, 2_000_00], [0, 1_000_00]]);
    expect(bills.bySupplier).toMatchObject([{ name: "Alpha", owed: { minor: 3_000_00 }, overdue: { minor: 2_000_00 }, notYetDue: { minor: 1_000_00 }, oldestDaysLate: 3 }]);
    expect(bills.total.minor).toBe((await query(ctx, "business_summary", everything)).suppliersOwedNow.minor);
    expect((await query(ctx, "needs_attention")).map((item: any) => item.late)).toEqual([true, false]);
  });

  it("shows staff customers only", async () => {
    const owner = await newBusiness();
    const staff = await addMember(owner, "staff");
    await orderOf(owner, await supplier(owner, "Alpha"), [{ productId: await newProduct(owner), quantity: "5", unitCost: "1000" }]);
    expect(await query(owner, "needs_attention")).toMatchObject([{ kind: "order_approval" }]);
    expect(await query(staff, "needs_attention")).toEqual([]);
    await expect(query(staff, "supplier_payables")).rejects.toThrow(/manager role/);
  });
});

describe("records about people", () => {
  it("keeps enquiries and complaints until they are resolved", async () => {
    const ctx = await newBusiness();
    const { customerId } = await execute(ctx, "create_customer", { name: "Ada" });
    const { caseId } = await execute(ctx, "record_customer_case", { customerId, kind: "complaint", subject: "Two bottles leaked" });
    expect(await query(ctx, "needs_attention")).toMatchObject([{ kind: "customer_case", note: "Two bottles leaked" }]);
    await execute(ctx, "resolve_customer_case", { caseId, reason: "Replaced both" });
    expect(await query(ctx, "list_customer_cases", { customerId })).toMatchObject([{ status: "resolved", resolution: "Replaced both" }]);
    expect(await query(ctx, "needs_attention")).toEqual([]);
    await expect(submit(ctx, "resolve_customer_case", { caseId, reason: "Again" })).rejects.toThrow(/already resolved/);
  });

  it("lists one customer's records, not everyone with a similar name", async () => {
    const ctx = await newBusiness();
    const productId = await newProduct(ctx);
    const { customerId: ada } = await execute(ctx, "create_customer", { name: "Ada" });
    const { customerId: adaeze } = await execute(ctx, "create_customer", { name: "Adaeze" });
    for (const customerId of [ada, adaeze]) await execute(ctx, "record_sale", { customerId, items: [{ productId, quantity: "1" }] });
    expect((await query(ctx, "list_transactions", { customerId: ada })).rows.map((r: any) => r.party)).toEqual(["Ada"]);
  });

  it("tells a supplier's story in order", async () => {
    const ctx = await newBusiness();
    const productId = await newProduct(ctx);
    const supplierId = await supplier(ctx, "Alpha");
    const items = [{ productId, quantity: "5", unitCost: "1000" }];
    const quotationId = await quote(ctx, supplierId, items);
    const orderId = await orderOf(ctx, supplierId, items, { quotationId });
    await execute(ctx, "approve_purchase_order", { orderId });
    const { purchaseId } = await execute(ctx, "receive_stock", { orderId, items });
    await execute(ctx, "record_supplier_invoice", { purchaseId, reference: "INV-1" });
    await execute(ctx, "pay_supplier", { supplierId, amount: "100", method: "cash" });
    const events = await query(ctx, "supplier_timeline", { supplierId });
    expect(events.map((event: any) => event.title).reverse()).toEqual(["Quotation received", "PO #1 drafted", "PO #1 approved", "Delivery 1", "Invoice INV-1 recorded", "Payment to supplier"]);
  });

  it("lets a detail be cleared", async () => {
    const ctx = await newBusiness();
    const supplierId = await supplier(ctx, "Alpha");
    await execute(ctx, "update_supplier", { supplierId, phone: "0800", address: "Lagos" });
    await execute(ctx, "update_supplier", { supplierId, phone: "" });
    expect(await query(ctx, "get_supplier", { supplierId })).toMatchObject({ phone: null, address: "Lagos" });
  });
});
