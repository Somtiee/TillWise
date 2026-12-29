/**
 * Works out what a report says from the records, as they are now. Totals that business_summary knows come from it, so a
 * report and the dashboard can never disagree. Sums over the rows on the page are integer sums of recorded amounts.
 */
import { and, asc, between, desc, eq, gte, lte, sql } from "drizzle-orm";
import {
  businesses, customerBalances, customers, expenseCategories, expenses, paymentAllocations, payments, productCategories, products, purchaseItems, purchaseOrders, purchases, saleBalances, saleDrafts, saleItems, saleReturnItems,
  saleReturns, sales, stockMovements, supplierBalances, suppliers,
} from "@/db/schema";
import { today, type TxCtx } from "@/core/context";
import { AppError } from "@/core/errors";
import { allocate, type Money, parseAmount, parseQuantity, safeInteger, share } from "@/core/money";
import type { Query } from "@/core/operations";
import { saleTotals } from "@/core/sale-math";
import { sentence } from "@/core/text";
import { listAccounts } from "@/modules/accounts";
import { openSales } from "@/modules/customers";
import { businessSummary, dailyTotals } from "@/modules/insights";
import { getOrder } from "@/modules/orders";
import { compareQuotations } from "@/modules/quotations";
import { paidState } from "@/modules/sales";
import { addDays, daysBetween } from "@/modules/shared";
import { loadProducts } from "@/modules/stock";
import { openBills } from "@/modules/suppliers";
import { percent, saleTaxes } from "@/modules/taxes";
import { type ReportKind, type ReportParams, reportSpec } from "./catalogue";
import type { Cell, Column, ColumnType, Figure, Party, ReportDoc, Section } from "./doc";

const MAX_ROWS = 5_000;

/** The parts a builder decides. The rest is the same on everything. */
type Draft = Partial<Omit<ReportDoc, "kind" | "business" | "currency">>;
type Range = { from: string; to: string };

const ask = <T>(ctx: TxCtx, query: Query, input: object) => query.run(ctx, input as never) as Promise<T>;
type Summary = Record<
  | "grossSales" | "discounts" | "returns" | "revenue" | "taxCollected" | "costOfGoods" | "grossProfit" | "expenses" | "stockWrittenOff" | "netProfit" | "cashIn" | "cashOut" | "refundsPaid" | "suppliersPaid" | "netCash"
  | "customersOweNow" | "suppliersOwedNow" | "stockValueNow" | "cashHeldNow", Money
> & { salesCount: number; expensesByCategory: { category: string; total: Money }[] };
const summarise = (ctx: TxCtx, range: Range) => ask<Summary>(ctx, businessSummary, range);

const column = (key: string, label: string, type: ColumnType = "text"): Column => ({ key, label, type });
const figure = (label: string, value: Cell, type: ColumnType = "money", strong = false): Figure => ({ label, value, type, ...(strong && { strong }) });
const add = (values: readonly (Cell | undefined)[]) => safeInteger(values.reduce<number>((total, value) => total + (typeof value === "number" ? value : 0), 0));

/** Adds up the columns named, and leaves the others empty. */
function section(key: string, title: string, columns: Column[], rows: Cell[][], empty: string, totalled: string[] = [], note?: string): Section {
  if (rows.length > MAX_ROWS) throw new AppError("invalid", `${title} would have ${rows.length.toLocaleString("en")} rows. Choose a shorter period`);
  const totals = totalled.length && rows.length ? columns.map((item, index): Cell => (index === 0 ? "Total" : totalled.includes(item.key) ? add(rows.map((row) => row[index])) : null)) : undefined;
  return { key, title, columns, rows, empty, ...(totals && { totals }), ...(note && { note }) };
}

const contact = (label: string, party: { name: string; address?: string | null; phone?: string | null; email?: string | null }): Party => ({
  label,
  name: party.name,
  lines: [party.address, party.phone, party.email].filter((line): line is string => Boolean(line)),
});

async function customerOf(ctx: TxCtx, id: string) {
  const [row] = await ctx.tx.select({ customer: customers, balance: customerBalances.balanceMinor }).from(customers).innerJoin(customerBalances, eq(customerBalances.customerId, customers.id)).where(eq(customers.id, id));
  if (!row) throw new AppError("not_found", "Customer not found");
  return row;
}
async function supplierOf(ctx: TxCtx, id: string) {
  const [row] = await ctx.tx.select({ supplier: suppliers, balance: supplierBalances.balanceMinor }).from(suppliers).innerJoin(supplierBalances, eq(supplierBalances.supplierId, suppliers.id)).where(eq(suppliers.id, id));
  if (!row) throw new AppError("not_found", "Supplier not found");
  return row;
}

const postedIn = ({ from, to }: Range) => and(eq(sales.status, "posted"), between(sales.occurredOn, from, to));

interface Performance { id: string; name: string; unit: string; categoryId: string | null; quantity: number; revenue: number; cost: number }

/** Sales by product, with each sale's discount shared over its lines and returns taken off, so it adds up to revenue. */
export async function performance(ctx: TxCtx, range: Range, categoryId?: string): Promise<Performance[]> {
  const { tx } = ctx;
  const lines = await tx
    .select({ saleId: sales.id, discount: sales.discountMinor, productId: saleItems.productId, quantity: saleItems.quantityMilli, total: saleItems.lineTotalMinor, cost: saleItems.lineCostMinor })
    .from(saleItems).innerJoin(sales, eq(sales.id, saleItems.saleId)).where(postedIn(range)).orderBy(asc(sales.number), asc(saleItems.position));
  const back = await tx
    .select({ productId: saleItems.productId, quantity: saleReturnItems.quantityMilli, net: saleReturnItems.netMinor, cost: saleReturnItems.costMinor })
    .from(saleReturnItems).innerJoin(saleReturns, eq(saleReturns.id, saleReturnItems.returnId)).innerJoin(saleItems, eq(saleItems.id, saleReturnItems.saleItemId))
    .where(and(eq(saleReturns.status, "posted"), between(saleReturns.occurredOn, range.from, range.to)));
  const found = new Map<string, { quantity: number; revenue: number; cost: number }>();
  const count = (id: string, quantity: number, revenue: number, cost: number) => {
    const row = found.get(id) ?? { quantity: 0, revenue: 0, cost: 0 };
    found.set(id, { quantity: row.quantity + quantity, revenue: row.revenue + revenue, cost: row.cost + cost });
  };
  const bySale = Map.groupBy(lines, (line) => line.saleId);
  for (const sale of bySale.values()) {
    const discounts = allocate(sale[0]!.discount, sale.map((line) => line.total));
    sale.forEach((line, index) => count(line.productId, line.quantity, line.total - discounts[index]!, line.cost));
  }
  for (const line of back) count(line.productId, -line.quantity, -line.net, -line.cost);
  if (!found.size) return [];
  const catalogue = await loadProducts(ctx, [...found.keys()], { inactive: true });
  return [...found]
    .map(([id, row]) => { const product = catalogue.get(id)!; return { id, name: product.name, unit: product.unit, categoryId: product.categoryId, ...row }; })
    .filter((row) => !categoryId || row.categoryId === categoryId)
    .sort((a, b) => b.revenue - a.revenue || a.name.localeCompare(b.name));
}

const soldSection = (rows: Performance[], title = "What sold") =>
  section("products", title, [column("product", "Product"), column("quantity", "Quantity", "quantity"), column("unit", "Unit"), column("revenue", "Sales", "money")], rows.map((row) => [row.name, row.quantity, row.unit, row.revenue]), "Nothing was sold.", ["revenue"], "After discounts and returns, before tax.");

async function moneyByMethod(ctx: TxCtx, range: Range) {
  const rows = await ctx.tx
    .select({ method: payments.method, count: sql<number>`count(*)::int`, total: sql`coalesce(sum(${payments.amountMinor}), 0)`.mapWith(safeInteger) })
    .from(payments).where(and(eq(payments.status, "posted"), eq(payments.direction, "in"), between(payments.occurredOn, range.from, range.to))).groupBy(payments.method).orderBy(desc(sql`sum(${payments.amountMinor})`));
  return section("payments", "Money received", [column("method", "Method"), column("count", "Payments", "number"), column("amount", "Amount", "money")], rows.map((row) => [sentence(row.method), row.count, row.total]), "No money was received.", ["count", "amount"], "Includes payments for earlier sales.");
}

async function daysOf(ctx: TxCtx, range: Range) {
  if (daysBetween(range.from, range.to) >= 92) return null;
  const days = await ask<{ date: string; revenue: Money; cashIn: Money; cashOut: Money }[]>(ctx, dailyTotals, range);
  return section("days", "Day by day", [column("date", "Date", "date"), column("revenue", "Sales", "money"), column("in", "Money in", "money"), column("out", "Money out", "money")], days.map((day) => [day.date, day.revenue.minor, day.cashIn.minor, day.cashOut.minor]), "", ["revenue", "in", "out"]);
}

/** The period of the same shape just before: the calendar month before, or the same number of days. */
export function periodBefore({ from, to }: Range): Range {
  if (from.endsWith("-01") && from.slice(0, 7) === to.slice(0, 7)) {
    const last = addDays(from, -1);
    const first = `${last.slice(0, 7)}-01`;
    if (addDays(to, 1).endsWith("-01")) return { from: first, to: last };
    const same = `${last.slice(0, 7)}-${to.slice(8)}`;
    return { from: first, to: same < last ? same : last };
  }
  const length = daysBetween(from, to) + 1;
  return { from: addDays(from, -length), to: addDays(from, -1) };
}

async function aged(ctx: TxCtx, of: "sales" | "bills", partyId?: string) {
  const now = today(ctx.business.timezone);
  const found = of === "sales"
    ? (await openSales(ctx)).map((row) => ({ party: row.customer, label: `Sale ${row.number}`, reference: null as string | null, date: row.date, dueOn: row.dueOn, owed: row.owedMinor }))
    : (await openBills(ctx)).map((row) => ({ party: row.supplier, label: `Delivery ${row.number}`, reference: row.reference, date: row.date, dueOn: row.dueOn, owed: row.owedMinor }));
  return found
    .filter((row) => !partyId || row.party.id === partyId)
    .map((row) => ({ ...row, late: Math.max(0, daysBetween(row.dueOn, now)) }))
    .sort((a, b) => a.party.name.localeCompare(b.party.name) || a.dueOn.localeCompare(b.dueOn));
}
type Aged = Awaited<ReturnType<typeof aged>>;

function ageSection(rows: Aged): Section {
  const buckets: [string, (late: number) => boolean][] = [["Not due yet", (late) => late === 0], ["1 to 30 days late", (late) => late > 0 && late <= 30], ["31 to 60 days late", (late) => late > 30 && late <= 60], ["61 to 90 days late", (late) => late > 60 && late <= 90], ["More than 90 days late", (late) => late > 90]];
  return section("ages", "By how late it is", [column("age", "Age"), column("count", "Records", "number"), column("owed", "Owed", "money")], buckets.map(([label, fits]) => { const some = rows.filter((row) => fits(row.late)); return [label, some.length, add(some.map((row) => row.owed))]; }), "", ["count", "owed"]);
}

function partySection(rows: Aged, title: string, empty: string): Section {
  const parties = [...Map.groupBy(rows, (row) => row.party.id).values()].map((some): Cell[] => [some[0]!.party.name, some.length, add(some.map((row) => row.owed)), add(some.filter((row) => row.late > 0).map((row) => row.owed))]);
  return section("parties", title, [column("name", "Name"), column("count", "Unpaid", "number"), column("owed", "Owed", "money"), column("overdue", "Of which late", "money")], parties.sort((a, b) => (b[2] as number) - (a[2] as number)), empty, ["count", "owed", "overdue"]);
}

const owedSection = (rows: Aged, record: string, withParty: boolean, empty: string) =>
  section("records", "Unpaid records", [...(withParty ? [column("party", "Name")] : []), column("record", record), column("reference", "Reference"), column("date", "Date", "date"), column("due", "Due", "date"), column("late", "Days late", "number"), column("owed", "Owed", "money")],
    rows.map((row) => [...(withParty ? [row.party.name] : []), row.label, row.reference, row.date, row.dueOn, row.late || null, row.owed]), empty, ["owed"]);

async function stockRows(ctx: TxCtx, categoryId?: string) {
  const rows = await ctx.tx
    .select({
      product: products, category: productCategories.name,
      onHand: sql`(select coalesce(sum(m.delta_milli), 0) from stock_movements m where m.business_id = products.business_id and m.product_id = products.id)`.mapWith(safeInteger),
    })
    .from(products).leftJoin(productCategories, eq(productCategories.id, products.categoryId)).where(categoryId ? eq(products.categoryId, categoryId) : undefined).orderBy(asc(sql`lower(${products.name})`), asc(products.id));
  return rows.map(({ product, ...row }) => {
    const held = Math.max(row.onHand, 0);
    return { ...row, product, active: product.archivedAt === null, value: share(product.costPriceMinor, held, 1000), atPrice: share(product.salePriceMinor, held, 1000) };
  });
}

const MOVEMENTS: Record<string, string> = { opening: "Opening stock", purchase: "Delivery", purchase_void: "Delivery reversed", sale: "Sale", sale_void: "Sale reversed", return: "Customer return", return_void: "Return reversed", damage: "Written off", correction: "Write-off reversed", adjustment: "Stock count" };

interface Entry { on: string; at: Date; what: string; reference: string | null; charge: number; credit: number }

/** Opening balance, everything that moved it, and the closing balance, which is the balance in the records when the period reaches today. */
function statement(entries: Entry[], { from, to }: Range, words: { charge: string; credit: string }): { section: Section; opening: number; closing: number; charged: number; credited: number } {
  const ordered = entries.filter((entry) => entry.on <= to).sort((a, b) => a.on.localeCompare(b.on) || a.at.getTime() - b.at.getTime());
  const opening = add(ordered.filter((entry) => entry.on < from).map((entry) => entry.charge - entry.credit));
  let balance = opening;
  const within = ordered.filter((entry) => entry.on >= from);
  const rows = within.map((entry): Cell[] => {
    balance = safeInteger(balance + entry.charge - entry.credit);
    return [entry.on, entry.what, entry.reference, entry.charge || null, entry.credit || null, balance];
  });
  const made = section("entries", "Transactions", [column("date", "Date", "date"), column("what", "Details"), column("reference", "Reference"), column("charge", words.charge, "money"), column("credit", words.credit, "money"), column("balance", "Balance", "money")],
    [[from, "Balance brought forward", null, null, null, opening], ...rows], "");
  made.totals = ["Closing balance", null, null, add(within.map((entry) => entry.charge)), add(within.map((entry) => entry.credit)), balance];
  return { section: made, opening, closing: balance, charged: add(within.map((entry) => entry.charge)), credited: add(within.map((entry) => entry.credit)) };
}

const paidLabel = { paid: "Paid", part_paid: "Part paid", unpaid: "Unpaid" } as const;
const itemColumns = (price = "Price") => [column("item", "Item"), column("quantity", "Quantity", "quantity"), column("unit", "Unit"), column("price", price, "money"), column("amount", "Amount", "money")];

type Builder = (ctx: TxCtx, params: Required<Pick<ReportParams, "from" | "to">> & ReportParams) => Promise<Draft>;

const BUILDERS: Record<ReportKind, Builder> = {
  async daily_sales(ctx, { from }) {
    const range = { from, to: from };
    const totals = await summarise(ctx, range);
    const rows = await ctx.tx
      .select({ sale: sales, customer: customers.name, owed: saleBalances.outstandingMinor, items: sql<string>`(select string_agg(i.product_name, ', ' order by i.position) from sale_items i where i.business_id = ${sales.businessId} and i.sale_id = ${sales.id})` })
      .from(sales).innerJoin(saleBalances, eq(saleBalances.saleId, sales.id)).leftJoin(customers, eq(customers.id, sales.customerId)).where(postedIn(range)).orderBy(asc(sales.number));
    return {
      period: range,
      summary: [figure("Sales", totals.salesCount, "number"), figure("Net sales", totals.revenue.minor), figure("Money received", totals.cashIn.minor), figure("Tax added", totals.taxCollected.minor)],
      sections: [
        section("sales", "Sales", [column("number", "Sale"), column("customer", "Customer"), column("items", "Items"), column("total", "Total", "money"), column("owed", "Still owed", "money")], rows.map((row) => [`Sale ${row.sale.number}`, row.customer ?? "Walk-in", row.items, row.sale.totalMinor, row.owed]), "There were no sales on this day.", ["total", "owed"], "Totals include tax and leave out goods returned later."),
        soldSection(await performance(ctx, range)),
        await moneyByMethod(ctx, range),
      ],
    };
  },

  async weekly_sales(ctx, range) {
    const totals = await summarise(ctx, range);
    const days = await daysOf(ctx, range);
    return {
      summary: [figure("Sales", totals.salesCount, "number"), figure("Net sales", totals.revenue.minor), figure("Gross profit", totals.grossProfit.minor), figure("Money received", totals.cashIn.minor)],
      sections: [...(days ? [days] : []), soldSection(await performance(ctx, range)), await moneyByMethod(ctx, range)],
    };
  },

  async monthly_summary(ctx, range) {
    const before = periodBefore(range);
    const [now, then] = [await summarise(ctx, range), await summarise(ctx, before)];
    const lines: [string, keyof Summary, 1 | -1][] = [["Sales before discounts", "grossSales", 1], ["Discounts", "discounts", -1], ["Goods returned", "returns", -1], ["Net sales", "revenue", 1], ["Cost of goods sold", "costOfGoods", -1], ["Gross profit", "grossProfit", 1], ["Expenses", "expenses", -1], ["Stock written off", "stockWrittenOff", -1], ["Net profit", "netProfit", 1]];
    const value = (from: Summary, name: keyof Summary, sign: 1 | -1) => (from[name] as Money).minor * sign || 0;
    const best = (await performance(ctx, range)).slice(0, 10);
    const days = await daysOf(ctx, range);
    const categories = [...new Set([...now.expensesByCategory, ...then.expensesByCategory].map((row) => row.category))];
    const spent = (from: Summary, name: string) => from.expensesByCategory.find((row) => row.category === name)?.total.minor ?? 0;
    return {
      summary: [figure("Net sales", now.revenue.minor), figure("Gross profit", now.grossProfit.minor), figure("Expenses", now.expenses.minor), figure("Net profit", now.netProfit.minor, "money", true)],
      facts: [{ label: "Compared with", value: `${before.from}|${before.to}`, type: "range" }],
      sections: [
        section("results", "Results", [column("line", "Line"), column("now", "This period", "money"), column("before", "Period before", "money"), column("change", "Change", "money")], lines.map(([label, name, sign]) => [label, value(now, name, sign), value(then, name, sign), value(now, name, sign) - value(then, name, sign)]), "", [], "Net profit is an estimate from the records here. Tax added to sales is not counted as income."),
        section("cash", "Cash", [column("line", "Line"), column("now", "This period", "money"), column("before", "Period before", "money")], ([["Money in", "cashIn", 1], ["Money out", "cashOut", -1], ["Net cash", "netCash", 1]] as [string, keyof Summary, 1 | -1][]).map(([label, name, sign]) => [label, value(now, name, sign), value(then, name, sign)]), ""),
        section("expenses", "Expenses by category", [column("category", "Category"), column("now", "This period", "money"), column("before", "Period before", "money")], categories.map((name) => [name, spent(now, name), spent(then, name)]), "No expenses were recorded.", ["now", "before"]),
        { ...soldSection(best, "Best sellers"), totals: undefined, note: "The ten products with the most sales, after discounts and returns." },
        section("position", "Where things stood when this was made", [column("line", "Line"), column("amount", "Amount", "money")], [["Customers owe", now.customersOweNow.minor], ["Owed to suppliers", now.suppliersOwedNow.minor], ["Stock at cost", now.stockValueNow.minor], ["Cash and bank, as recorded", now.cashHeldNow.minor]], ""),
        ...(days ? [days] : []),
      ],
    };
  },

  async income_expense(ctx, { from, to, expenseCategory }) {
    const totals = await summarise(ctx, { from, to });
    const rows = await ctx.tx
      .select({ expense: expenses, category: expenseCategories.name, supplier: suppliers.name })
      .from(expenses).innerJoin(expenseCategories, eq(expenseCategories.slug, expenses.category)).leftJoin(suppliers, eq(suppliers.id, expenses.supplierId))
      .where(and(eq(expenses.status, "posted"), between(expenses.occurredOn, from, to), expenseCategory ? eq(expenses.category, expenseCategory) : undefined)).orderBy(asc(expenses.occurredOn), asc(expenses.createdAt));
    return {
      facts: expenseCategory ? [{ label: "Expenses listed", value: rows[0]?.category ?? sentence(expenseCategory) }] : [],
      summary: [figure("Net sales", totals.revenue.minor), figure("Expenses", totals.expenses.minor), figure("Net profit", totals.netProfit.minor, "money", true)],
      sections: [
        section("income", "Income", [column("line", "Line"), column("amount", "Amount", "money")], [["Sales before discounts", totals.grossSales.minor], ["Discounts", -totals.discounts.minor || 0], ["Goods returned", -totals.returns.minor || 0], ["Cost of goods sold", -totals.costOfGoods.minor || 0]], "", ["amount"], "The total is gross profit."),
        section("categories", "Expenses by category", [column("category", "Category"), column("amount", "Amount", "money")], totals.expensesByCategory.map((row) => [row.category, row.total.minor]), "No expenses were recorded.", ["amount"]),
        section("result", "Result", [column("line", "Line"), column("amount", "Amount", "money")], [["Gross profit", totals.grossProfit.minor], ["Expenses", -totals.expenses.minor || 0], ["Stock written off", -totals.stockWrittenOff.minor || 0]], "", ["amount"], "The total is net profit."),
        section("expenses", "Every expense", [column("date", "Date", "date"), column("description", "What for"), column("category", "Category"), column("supplier", "Paid to"), column("reference", "Receipt"), column("amount", "Amount", "money")], rows.map((row) => [row.expense.occurredOn, row.expense.description, row.category, row.supplier, row.expense.documentRef, row.expense.amountMinor]), "No expenses were recorded.", ["amount"]),
      ],
    };
  },

  async cash_flow(ctx, { from, to }) {
    const totals = await summarise(ctx, { from, to });
    type Account = { name: string; openingBalance: Money; moneyIn: Money; moneyOut: Money; transfersIn: Money; transfersOut: Money };
    const net = (account: Account) => account.moneyIn.minor - account.moneyOut.minor + account.transfersIn.minor - account.transfersOut.minor;
    const [earlier, during] = [await ask<Account[]>(ctx, listAccounts, { to: addDays(from, -1), includeClosed: true }), await ask<Account[]>(ctx, listAccounts, { from, to, includeClosed: true })];
    const rows = during.map((account, index): Cell[] => {
      const opening = account.openingBalance.minor + net(earlier[index]!);
      return [account.name, opening, account.moneyIn.minor, account.moneyOut.minor, account.transfersIn.minor - account.transfersOut.minor, opening + net(account)];
    });
    const accounted = { in: add(during.map((account) => account.moneyIn.minor)), out: add(during.map((account) => account.moneyOut.minor)) };
    const older = [totals.cashIn.minor - accounted.in, totals.cashOut.minor - accounted.out] as const;
    return {
      summary: [figure("Money in", totals.cashIn.minor), figure("Money out", totals.cashOut.minor), figure("Net cash", totals.netCash.minor, "money", true)],
      sections: [
        await moneyByMethod(ctx, { from, to }),
        section("out", "Money paid out", [column("line", "What for"), column("amount", "Amount", "money")], ([["Suppliers", totals.suppliersPaid.minor], ["Refunds to customers", totals.refundsPaid.minor], ...totals.expensesByCategory.map((row) => [row.category, row.total.minor])] as Cell[][]).filter((row) => row[1]), "No money was paid out.", ["amount"]),
        section("accounts", "By account", [column("account", "Account"), column("opening", "At the start", "money"), column("in", "In", "money"), column("out", "Out", "money"), column("transfers", "Transfers", "money"), column("closing", "At the end", "money")], rows, "There are no accounts.", ["opening", "in", "out", "transfers", "closing"],
          older.some(Boolean) ? "Money from imported older records is counted above, but belongs to no account here." : undefined),
      ],
    };
  },

  async customer_balances(ctx, { customerId }) {
    const rows = await aged(ctx, "sales", customerId);
    return {
      parties: customerId ? [contact("Customer", (await customerOf(ctx, customerId)).customer)] : [],
      summary: [figure("Owed to you", add(rows.map((row) => row.owed)), "money", true), figure("Of which late", add(rows.filter((row) => row.late).map((row) => row.owed))), figure("Customers", new Set(rows.map((row) => row.party.id)).size, "number")],
      sections: [partySection(rows, "By customer", "Nobody owes you anything."), ageSection(rows), owedSection(rows, "Sale", true, "Every sale is paid.")],
    };
  },

  async supplier_payables(ctx, { supplierId }) {
    const rows = await aged(ctx, "bills", supplierId);
    return {
      parties: supplierId ? [contact("Supplier", (await supplierOf(ctx, supplierId)).supplier)] : [],
      summary: [figure("You owe", add(rows.map((row) => row.owed)), "money", true), figure("Of which late", add(rows.filter((row) => row.late).map((row) => row.owed))), figure("Suppliers", new Set(rows.map((row) => row.party.id)).size, "number")],
      sections: [partySection(rows, "By supplier", "You owe suppliers nothing."), ageSection(rows), owedSection(rows, "Delivery", true, "Every delivery is paid.")],
    };
  },

  async current_stock(ctx, { productCategoryId }) {
    const rows = (await stockRows(ctx, productCategoryId)).filter((row) => row.active);
    const state = (row: (typeof rows)[number]) => (row.onHand <= 0 ? "Out of stock" : row.onHand <= row.product.reorderLevelMilli ? "Low" : "In stock");
    return {
      summary: [figure("Products", rows.length, "number"), figure("Low", rows.filter((row) => state(row) === "Low").length, "number"), figure("Out of stock", rows.filter((row) => state(row) === "Out of stock").length, "number")],
      sections: [section("stock", "Stock", [column("product", "Product"), column("sku", "Code"), column("category", "Category"), column("onHand", "In stock", "quantity"), column("unit", "Unit"), column("reorder", "Low level", "quantity"), column("state", "Status"), column("price", "Price", "money")], rows.map((row) => [row.product.name, row.product.sku, row.category, row.onHand, row.product.unit, row.product.reorderLevelMilli || null, state(row), row.product.salePriceMinor]), "There are no products.")],
    };
  },

  async low_stock(ctx, { productCategoryId }) {
    const rows = (await stockRows(ctx, productCategoryId)).filter((row) => row.active && row.onHand <= row.product.reorderLevelMilli).sort((a, b) => a.onHand - a.product.reorderLevelMilli - (b.onHand - b.product.reorderLevelMilli));
    return {
      summary: [figure("Low or out", rows.length, "number"), figure("Out of stock", rows.filter((row) => row.onHand <= 0).length, "number")],
      sections: [section("low", "Products to reorder", [column("product", "Product"), column("sku", "Code"), column("category", "Category"), column("onHand", "In stock", "quantity"), column("reorder", "Low level", "quantity"), column("short", "Below by", "quantity"), column("unit", "Unit"), column("cost", "Last average cost", "money")], rows.map((row) => [row.product.name, row.product.sku, row.category, row.onHand, row.product.reorderLevelMilli, row.product.reorderLevelMilli - row.onHand, row.product.unit, row.product.costPriceMinor]), "Nothing is low.")],
    };
  },

  async stock_movements(ctx, { from, to, productCategoryId }) {
    const rows = await ctx.tx
      .select({ movement: stockMovements, product: products.name, unit: products.unit, sale: sales.number, purchase: purchases.number })
      .from(stockMovements).innerJoin(products, eq(products.id, stockMovements.productId)).leftJoin(sales, eq(sales.id, stockMovements.saleId)).leftJoin(purchases, eq(purchases.id, stockMovements.purchaseId))
      .where(and(gte(stockMovements.occurredOn, from), lte(stockMovements.occurredOn, to), productCategoryId ? eq(products.categoryId, productCategoryId) : undefined))
      .orderBy(asc(stockMovements.occurredOn), asc(stockMovements.createdAt), asc(stockMovements.id)).limit(MAX_ROWS + 1);
    const value = ({ deltaMilli, unitCostMinor }: (typeof rows)[number]["movement"]) => { const size = share(unitCostMinor, Math.abs(deltaMilli), 1000); return deltaMilli < 0 ? -size : size; };
    const kinds = [...Map.groupBy(rows, (row) => row.movement.kind)].map(([kind, some]): Cell[] => [MOVEMENTS[kind] ?? sentence(kind), some.length, add(some.map((row) => value(row.movement)))]);
    return {
      summary: [figure("Movements", rows.length, "number"), figure("Change in stock value", add(rows.map((row) => value(row.movement))))],
      sections: [
        section("kinds", "By reason", [column("kind", "Reason"), column("count", "Movements", "number"), column("value", "Value at cost", "money")], kinds, "Stock did not move.", ["count", "value"]),
        section("movements", "Every movement", [column("date", "Date", "date"), column("product", "Product"), column("kind", "Reason"), column("change", "Change", "quantity"), column("unit", "Unit"), column("record", "Record"), column("note", "Note"), column("value", "Value at cost", "money")], rows.map((row) => [row.movement.occurredOn, row.product, MOVEMENTS[row.movement.kind] ?? sentence(row.movement.kind), row.movement.deltaMilli, row.unit, row.sale ? `Sale ${row.sale}` : row.purchase ? `Delivery ${row.purchase}` : null, row.movement.reason, value(row.movement)]), "Stock did not move.", ["value"]),
      ],
    };
  },

  async stock_valuation(ctx, { productCategoryId }) {
    // Inactive products still on the shelf are worth something, and business_summary counts them too.
    const rows = (await stockRows(ctx, productCategoryId)).filter((row) => row.onHand > 0);
    const byCategory = [...Map.groupBy(rows, (row) => row.category ?? "No category")].map(([name, some]): Cell[] => [name, some.length, add(some.map((row) => row.value)), add(some.map((row) => row.atPrice))]);
    return {
      summary: [figure("Stock at cost", add(rows.map((row) => row.value)), "money", true), figure("Stock at your prices", add(rows.map((row) => row.atPrice))), figure("Products in stock", rows.length, "number")],
      sections: [
        section("categories", "By category", [column("category", "Category"), column("count", "Products", "number"), column("value", "At cost", "money"), column("atPrice", "At your prices", "money")], byCategory.sort((a, b) => (b[2] as number) - (a[2] as number)), "There is no stock.", ["count", "value", "atPrice"]),
        section("products", "By product", [column("product", "Product"), column("sku", "Code"), column("onHand", "In stock", "quantity"), column("unit", "Unit"), column("cost", "Average cost", "money"), column("value", "At cost", "money"), column("atPrice", "At your prices", "money")], rows.map((row) => [row.active ? row.product.name : `${row.product.name} (inactive)`, row.product.sku, row.onHand, row.product.unit, row.product.costPriceMinor, row.value, row.atPrice]), "There is no stock.", ["value", "atPrice"], "Valued at weighted average cost."),
      ],
    };
  },

  async product_performance(ctx, { from, to, productCategoryId }) {
    const rows = await performance(ctx, { from, to }, productCategoryId);
    const [revenue, cost] = [add(rows.map((row) => row.revenue)), add(rows.map((row) => row.cost))];
    const margin = (sold: number, spent: number) => (sold > 0 ? Math.round(((sold - spent) * 1000) / sold) * 100 : null);
    const made = section("products", "By product", [column("product", "Product"), column("quantity", "Quantity", "quantity"), column("unit", "Unit"), column("revenue", "Sales", "money"), column("cost", "Cost", "money"), column("profit", "Gross profit", "money"), column("margin", "Margin", "percent")], rows.map((row) => [row.name, row.quantity, row.unit, row.revenue, row.cost, row.revenue - row.cost, margin(row.revenue, row.cost)]), "Nothing was sold.", ["revenue", "cost", "profit"], "After discounts and returns, before tax.");
    if (made.totals) made.totals[6] = margin(revenue, cost);
    return { summary: [figure("Net sales", revenue), figure("Gross profit", revenue - cost, "money", true), figure("Products sold", rows.length, "number")], sections: [made] };
  },

  async customer_statement(ctx, { from, to, customerId }) {
    const { customer } = await customerOf(ctx, customerId!);
    const { tx } = ctx;
    const mine = await tx.select().from(sales).where(and(eq(sales.customerId, customer.id), eq(sales.status, "posted")));
    const paid = await tx.select({ payment: payments, sale: sales.number }).from(payments).leftJoin(sales, eq(sales.id, payments.saleId)).where(and(eq(payments.customerId, customer.id), eq(payments.status, "posted")));
    const back = await tx.select({ returned: saleReturns, sale: sales.number }).from(saleReturns).innerJoin(sales, eq(sales.id, saleReturns.saleId)).where(and(eq(saleReturns.customerId, customer.id), eq(saleReturns.status, "posted")));
    const made = statement(
      [
        ...mine.map((sale) => ({ on: sale.occurredOn, at: sale.createdAt, what: `Sale ${sale.number}`, reference: sale.reference, charge: sale.totalMinor, credit: 0 })),
        ...back.map(({ returned, sale }) => ({ on: returned.occurredOn, at: returned.createdAt, what: `Goods returned from sale ${sale}`, reference: null, charge: 0, credit: returned.totalMinor })),
        ...paid.map(({ payment, sale }) => payment.direction === "in"
          ? { on: payment.occurredOn, at: payment.createdAt, what: `Payment received by ${payment.method}${sale ? ` for sale ${sale}` : ""}`, reference: payment.reference, charge: 0, credit: payment.amountMinor }
          : { on: payment.occurredOn, at: payment.createdAt, what: `Refund paid by ${payment.method}`, reference: payment.reference, charge: payment.amountMinor, credit: 0 }),
      ], { from, to }, { charge: "Charges", credit: "Payments and credits" });
    return {
      parties: [contact("Statement for", customer)],
      summary: [figure("Brought forward", made.opening), figure("Charges", made.charged), figure("Payments and credits", made.credited), figure(made.closing < 0 ? "Closing balance, in your favour" : "Balance due", Math.abs(made.closing), "money", true)],
      sections: [made.section],
      notes: customer.termsDays ? [`Payment terms: ${customer.termsDays} days.`] : [],
    };
  },

  async customer_balance_statement(ctx, { customerId }) {
    const { customer } = await customerOf(ctx, customerId!);
    const rows = await aged(ctx, "sales", customer.id);
    return {
      parties: [contact("Statement for", customer)],
      summary: [figure("Balance due", add(rows.map((row) => row.owed)), "money", true), figure("Of which late", add(rows.filter((row) => row.late).map((row) => row.owed)))],
      sections: [owedSection(rows, "Sale", false, "Everything is paid. Thank you."), ageSection(rows)],
      notes: customer.termsDays ? [`Payment terms: ${customer.termsDays} days.`] : [],
    };
  },

  async customer_activity(ctx, { from, to }) {
    const total = (expression: ReturnType<typeof sql>) => expression.mapWith(safeInteger);
    const sold = await ctx.tx.select({ id: sales.customerId, count: sql<number>`count(*)::int`, value: total(sql`coalesce(sum(${sales.totalMinor}), 0)`), last: sql<string>`max(${sales.occurredOn})::text` }).from(sales).where(postedIn({ from, to })).groupBy(sales.customerId);
    const paid = await ctx.tx.select({ id: payments.customerId, value: total(sql`coalesce(sum(${payments.amountMinor}), 0)`) }).from(payments).where(and(eq(payments.status, "posted"), eq(payments.direction, "in"), between(payments.occurredOn, from, to))).groupBy(payments.customerId);
    const people = await ctx.tx.select({ id: customers.id, name: customers.name, phone: customers.phone, balance: customerBalances.balanceMinor }).from(customers).innerJoin(customerBalances, eq(customerBalances.customerId, customers.id)).orderBy(asc(customers.name));
    const rows = [{ id: null, name: "Walk-in customers", phone: null, balance: 0 }, ...people].flatMap((person): Cell[][] => {
      const bought = sold.find((row) => row.id === person.id);
      const received = paid.find((row) => row.id === person.id)?.value ?? 0;
      return bought || received ? [[person.name, person.phone, bought?.count ?? 0, bought?.value ?? 0, received, bought?.last ?? null, Math.max(person.balance, 0)]] : [];
    });
    return {
      summary: [figure("Customers served", rows.filter((row) => row[1] !== null || row[0] !== "Walk-in customers").length, "number"), figure("Sales", add(sold.map((row) => row.count)), "number"), figure("Bought", add(sold.map((row) => row.value)))],
      sections: [section("customers", "By customer", [column("name", "Customer"), column("phone", "Phone"), column("count", "Sales", "number"), column("bought", "Bought", "money"), column("paid", "Paid", "money"), column("last", "Last sale", "date"), column("owes", "Owes now", "money")], rows.sort((a, b) => (b[3] as number) - (a[3] as number)), "No customer bought or paid.", ["count", "bought", "paid", "owes"], "Bought includes tax and leaves out later returns.")],
    };
  },

  async supplier_statement(ctx, { from, to, supplierId }) {
    const { supplier } = await supplierOf(ctx, supplierId!);
    const bills = await ctx.tx.select().from(purchases).where(and(eq(purchases.supplierId, supplier.id), eq(purchases.status, "received")));
    const paid = await ctx.tx.select({ payment: payments, purchase: purchases.number }).from(payments).leftJoin(purchases, eq(purchases.id, payments.purchaseId)).where(and(eq(payments.supplierId, supplier.id), eq(payments.status, "posted")));
    const made = statement(
      [
        ...bills.map((bill) => ({ on: bill.receivedOn ?? bill.orderedOn, at: bill.createdAt, what: `Delivery ${bill.number}`, reference: bill.reference, charge: bill.totalMinor, credit: 0 })),
        ...paid.map(({ payment, purchase }) => ({ on: payment.occurredOn, at: payment.createdAt, what: `Payment by ${payment.method}${purchase ? ` for delivery ${purchase}` : ""}`, reference: payment.reference, charge: 0, credit: payment.amountMinor })),
      ], { from, to }, { charge: "Deliveries", credit: "Payments" });
    return {
      parties: [contact("Supplier", supplier)],
      summary: [figure("Brought forward", made.opening), figure("Deliveries", made.charged), figure("Payments", made.credited), figure(made.closing < 0 ? "Paid in advance" : "You owe", Math.abs(made.closing), "money", true)],
      sections: [made.section],
      notes: supplier.paymentTerms ? [`Payment terms: ${supplier.paymentTerms}.`] : [],
    };
  },

  async supplier_purchases(ctx, { from, to, supplierId }) {
    const received = and(eq(purchases.status, "received"), between(sql`coalesce(${purchases.receivedOn}, ${purchases.orderedOn})`, from, to), supplierId ? eq(purchases.supplierId, supplierId) : undefined);
    const bills = await ctx.tx.select({ purchase: purchases, supplier: suppliers.name }).from(purchases).leftJoin(suppliers, eq(suppliers.id, purchases.supplierId)).where(received).orderBy(asc(purchases.receivedOn), asc(purchases.number));
    const lines = await ctx.tx.select({ name: products.name, unit: products.unit, id: products.id, quantity: purchaseItems.quantityMilli, total: purchaseItems.lineTotalMinor }).from(purchaseItems).innerJoin(purchases, eq(purchases.id, purchaseItems.purchaseId)).innerJoin(products, eq(products.id, purchaseItems.productId)).where(received);
    const goods = [...Map.groupBy(lines, (line) => line.id).values()].map((some): Cell[] => { const [quantity, total] = [add(some.map((line) => line.quantity)), add(some.map((line) => line.total))]; return [some[0]!.name, quantity, some[0]!.unit, share(total, 1000, quantity), total]; });
    return {
      parties: supplierId ? [contact("Supplier", (await supplierOf(ctx, supplierId)).supplier)] : [],
      summary: [figure("Bought", add(bills.map((row) => row.purchase.totalMinor)), "money", true), figure("Deliveries", bills.length, "number")],
      sections: [
        section("products", "What was bought", [column("product", "Product"), column("quantity", "Quantity", "quantity"), column("unit", "Unit"), column("average", "Average cost", "money"), column("total", "Total", "money")], goods.sort((a, b) => (b[4] as number) - (a[4] as number)), "Nothing was received.", ["total"]),
        section("deliveries", "Deliveries", [column("number", "Delivery"), column("date", "Date", "date"), column("supplier", "Supplier"), column("reference", "Invoice"), column("total", "Total", "money")], bills.map(({ purchase, supplier }) => [`Delivery ${purchase.number}`, purchase.receivedOn ?? purchase.orderedOn, supplier, purchase.reference, purchase.totalMinor]), "Nothing was received.", ["total"], "Includes delivery fees and other charges on the bill."),
      ],
    };
  },

  async quotation_comparison(ctx, { quotationIds }) {
    type Compared = { totalsComparable: boolean; why: string[]; quotes: { id: string; supplier: { name: string }; quotedOn: string; validUntil: string | null; deliveryDays: number | null; deliveryFee: Money; paymentTerms: string | null; conditions: string | null; subtotal: Money; total: Money }[]; lines: { name: string; unit: string | null; cells: ({ missing: true } | { missing: false; quantity: string; unit: string; unitCost: Money; total: Money })[] }[] };
    const found = await ask<Compared>(ctx, compareQuotations, { quotationIds });
    const names = found.quotes.map((quote, index) => column(`q${index}`, quote.supplier.name, "money"));
    return {
      sections: [
        section("quotes", "The quotations", [column("supplier", "Supplier"), column("date", "Quoted", "date"), column("valid", "Valid until", "date"), column("days", "Delivery days", "number"), column("terms", "Payment terms"), column("goods", "Goods", "money"), column("fee", "Delivery", "money"), column("total", "Total", "money")], found.quotes.map((quote) => [quote.supplier.name, quote.quotedOn, quote.validUntil, quote.deliveryDays, quote.paymentTerms, quote.subtotal.minor, quote.deliveryFee.minor, quote.total.minor]), ""),
        section("lines", "Price of one", [column("item", "Item"), ...names], found.lines.map((line) => [line.name, ...line.cells.map((cell) => (cell.missing ? null : cell.unitCost.minor))]), "", [], "Each price is for the unit that supplier quoted. An empty box was not quoted."),
        section("quantities", "What was quoted", [column("item", "Item"), ...names.map((name) => ({ ...name, type: "text" as const }))], found.lines.map((line) => [line.name, ...line.cells.map((cell) => (cell.missing ? "Not quoted" : `${cell.quantity} ${cell.unit}`))]), ""),
      ],
      notes: found.totalsComparable ? [] : ["The totals cannot be set against each other:", ...found.why.map((why) => `${why}.`)],
    };
  },

  async sales_invoice(ctx, { saleId }) {
    const [row] = await ctx.tx.select({ sale: sales, customer: customers, balance: { paidMinor: saleBalances.paidMinor, refundedMinor: saleBalances.refundedMinor, returnedMinor: saleBalances.returnedMinor, outstandingMinor: saleBalances.outstandingMinor } }).from(sales).innerJoin(saleBalances, eq(saleBalances.saleId, sales.id)).leftJoin(customers, eq(customers.id, sales.customerId)).where(eq(sales.id, saleId!));
    if (!row) throw new AppError("not_found", "Sale not found");
    const { sale, customer, balance } = row;
    const items = await ctx.tx.select().from(saleItems).where(eq(saleItems.saleId, sale.id)).orderBy(asc(saleItems.position));
    const catalogue = await loadProducts(ctx, items.map((item) => item.productId), { inactive: true });
    const state = sale.status === "voided" ? null : paidState(balance.outstandingMinor, balance.paidMinor);
    const taxes = sale.taxLines.length || !sale.taxMinor ? sale.taxLines : [{ name: "Tax", amountMinor: sale.taxMinor }];
    return {
      status: state ? { label: paidLabel[state], tone: state === "paid" ? "ok" : "warn" } : { label: "Cancelled", tone: "danger" },
      parties: [customer ? contact("Bill to", customer) : { label: "Bill to", name: "Walk-in customer", lines: [] }],
      facts: [{ label: "Sale", value: String(sale.number) }, { label: "Issued", value: sale.occurredOn, type: "date" as const }, ...(customer && balance.outstandingMinor > 0 ? [{ label: "Due", value: addDays(sale.occurredOn, customer.termsDays), type: "date" as const }] : []), ...(sale.reference ? [{ label: "Reference", value: sale.reference }] : [])],
      sections: [section("items", "Items", itemColumns(), items.map((item) => [item.productName, item.quantityMilli, catalogue.get(item.productId)!.unit, item.unitPriceMinor, item.lineTotalMinor]), "")],
      totals: [
        figure("Subtotal", sale.subtotalMinor), ...(sale.discountMinor ? [figure("Discount", -sale.discountMinor)] : []), ...taxes.map((tax) => figure(`${tax.name}${"rateMilli" in tax && tax.rateMilli ? ` ${percent(tax.rateMilli)}` : ""}`, tax.amountMinor)),
        figure("Total", sale.totalMinor, "money", true), ...(balance.returnedMinor ? [figure("Goods returned", -balance.returnedMinor)] : []), ...(balance.paidMinor ? [figure("Paid", -balance.paidMinor)] : []), ...(balance.refundedMinor ? [figure("Refunded", balance.refundedMinor)] : []),
        ...(sale.status === "posted" ? [figure("Balance due", balance.outstandingMinor, "money", true)] : []),
      ],
      notes: sale.status === "voided" ? ["This sale was cancelled. Nothing is due on it."] : [],
    };
  },

  async payment_receipt(ctx, { paymentId }) {
    const [row] = await ctx.tx.select({ payment: payments, customer: customers, balance: customerBalances.balanceMinor }).from(payments).leftJoin(customers, eq(customers.id, payments.customerId)).leftJoin(customerBalances, eq(customerBalances.customerId, payments.customerId)).where(and(eq(payments.id, paymentId!), eq(payments.direction, "in")));
    if (!row) throw new AppError("not_found", "Payment not found");
    const { payment, customer } = row;
    const settled = await ctx.tx.select({ number: sales.number, on: sales.occurredOn, total: sales.totalMinor, amount: paymentAllocations.amountMinor }).from(paymentAllocations).innerJoin(sales, and(eq(sales.id, paymentAllocations.saleId), eq(sales.status, "posted"))).where(eq(paymentAllocations.paymentId, payment.id)).orderBy(asc(sales.number));
    const left = payment.amountMinor - add(settled.map((item) => item.amount));
    const voided = payment.status === "voided";
    const rows: Cell[][] = settled.map((item) => [`Sale ${item.number}`, item.on, item.total, item.amount]);
    if (left > 0) rows.push(["Kept as credit", null, null, left]);
    return {
      status: voided ? { label: "Cancelled", tone: "danger" } : { label: "Received", tone: "ok" },
      parties: [customer ? contact("Received from", customer) : { label: "Received from", name: "Walk-in customer", lines: [] }],
      facts: [{ label: "Date", value: payment.occurredOn, type: "date" as const }, { label: "Method", value: sentence(payment.method) }, ...(payment.reference ? [{ label: "Reference", value: payment.reference }] : [])],
      sections: [section("settled", "What it paid for", [column("for", "For"), column("date", "Date", "date"), column("total", "Sale total", "money"), column("amount", "Amount", "money")], voided ? [] : rows, "This payment was cancelled.")],
      totals: [figure("Amount received", payment.amountMinor, "money", true), ...(customer && !voided ? [figure(row.balance! < 0 ? "Credit with us" : "Balance still owed", Math.abs(row.balance!))] : [])],
      notes: voided ? ["This payment was cancelled and does not count."] : [],
    };
  },

  async purchase_order(ctx, { orderId }) {
    type Order = { number: number; status: string; supplier: { id: string }; orderedOn: string; expectedOn: string | null; deliveryFee: Money; subtotal: Money; total: Money; paymentTerms: string | null; note: string | null; items: { name: string; unit: string; orderedMilli: number; unitCost: Money; lineTotal: Money }[] };
    const order = await ask<Order>(ctx, getOrder, { orderId });
    const { supplier } = await supplierOf(ctx, order.supplier.id);
    const [{ status }] = (await ctx.tx.select({ status: purchaseOrders.status }).from(purchaseOrders).where(eq(purchaseOrders.id, orderId!))) as [{ status: string }];
    const cancelled = status === "voided";
    const labels: Record<string, string> = { draft: "Draft, not approved", partial: "Part received", voided: "Cancelled" };
    return {
      status: { label: labels[status] ?? sentence(status), tone: cancelled ? "danger" : status === "draft" ? "warn" : "ok" },
      parties: [contact("Supplier", supplier)],
      facts: [{ label: "Ordered", value: order.orderedOn, type: "date" as const }, ...(order.expectedOn ? [{ label: "Expected", value: order.expectedOn, type: "date" as const }] : []), ...(order.paymentTerms ? [{ label: "Payment terms", value: order.paymentTerms }] : [])],
      sections: [section("items", "Items", itemColumns("Unit cost"), order.items.map((item) => [item.name, item.orderedMilli, item.unit, item.unitCost.minor, item.lineTotal.minor]), "")],
      totals: [figure("Subtotal", order.subtotal.minor), ...(order.deliveryFee.minor ? [figure("Delivery", order.deliveryFee.minor)] : []), figure("Total", order.total.minor, "money", true)],
      notes: [...(cancelled ? ["This order was cancelled. Please do not deliver it."] : []), ...(order.note ? [order.note] : [])],
    };
  },

  async customer_quotation(ctx, { draftId, validUntil }) {
    const [draft] = await ctx.tx.select().from(saleDrafts).where(eq(saleDrafts.id, draftId!));
    if (!draft) throw new AppError("not_found", "Draft not found");
    const { currency } = ctx.business;
    const input = draft.input as { customerId?: string; items: { productId: string; quantity: string; unitPrice?: string }[]; discount?: string; taxRateIds?: string[] };
    const catalogue = await loadProducts(ctx, input.items.map((item) => item.productId), { inactive: true });
    const lines = input.items.filter((item) => item.quantity).map((item) => { const product = catalogue.get(item.productId)!; return { product, quantityMilli: parseQuantity(item.quantity), unitPriceMinor: item.unitPrice ? parseAmount(item.unitPrice, currency) : product.salePriceMinor }; });
    if (!lines.length) throw new AppError("invalid", "This draft has no quantities yet");
    const totals = saleTotals({ lines, discountMinor: parseAmount(input.discount || "0", currency), taxRates: await saleTaxes(ctx, input.taxRateIds) });
    const customer = input.customerId ? (await customerOf(ctx, input.customerId)).customer : null;
    return {
      status: draft.status === "open" ? { label: "Offer", tone: "neutral" } : { label: draft.status === "posted" ? "Accepted" : "Withdrawn", tone: draft.status === "posted" ? "ok" : "danger" },
      parties: customer ? [contact("Prepared for", customer)] : [],
      facts: validUntil ? [{ label: "Valid until", value: validUntil, type: "date" as const }] : [],
      sections: [section("items", "Items", itemColumns(), lines.map((line) => [line.product.name, line.quantityMilli, line.product.unit, line.unitPriceMinor, share(line.unitPriceMinor, line.quantityMilli, 1000)]), "")],
      totals: [figure("Subtotal", totals.subtotalMinor), ...(totals.discountMinor ? [figure("Discount", -totals.discountMinor)] : []), ...totals.taxLines.map((tax) => figure(`${tax.name}${tax.rateMilli ? ` ${percent(tax.rateMilli)}` : ""}`, tax.amountMinor)), figure("Total", totals.totalMinor, "money", true)],
      notes: ["This is an offer, not an invoice. Nothing is due until you accept it."],
    };
  },
};

/** Fills in what a report needs, and refuses what it can't use. */
export function checkParams(ctx: TxCtx, kind: ReportKind, params: ReportParams): ReportParams {
  const { needs, offers = [] } = reportSpec(kind);
  const now = today(ctx.business.timezone);
  const kept: ReportParams = {};
  const take = <Name extends keyof ReportParams>(name: Name, missing?: string) => {
    if (params[name]) kept[name] = params[name];
    else if (missing) throw new AppError("invalid", missing);
  };
  if (needs.includes("day")) kept.from = kept.to = params.from ?? now;
  if (needs.includes("period")) {
    kept.from = params.from ?? `${now.slice(0, 7)}-01`;
    kept.to = params.to ?? now;
    if (kept.from > kept.to) throw new AppError("invalid", "The first day is after the last day");
  }
  if (kept.to && kept.to > now) {
    // The rest of this month has nothing in it yet, but a report wholly in the future is a mistake.
    if (kept.from! > now) throw new AppError("invalid", "Choose days up to today");
    kept.to = now;
  }
  if (needs.includes("customer")) take("customerId", "Choose a customer");
  if (needs.includes("supplier")) take("supplierId", "Choose a supplier");
  if (needs.includes("sale")) take("saleId", "Choose a sale");
  if (needs.includes("payment")) take("paymentId", "Choose a payment");
  if (needs.includes("order")) take("orderId", "Choose a purchase order");
  if (needs.includes("draft")) take("draftId", "Choose a draft");
  if (needs.includes("quotations")) {
    if ((params.quotationIds?.length ?? 0) < 2) throw new AppError("invalid", "Choose at least two quotations");
    kept.quotationIds = [...params.quotationIds!].sort();
  }
  if (offers.includes("customer")) take("customerId");
  if (offers.includes("supplier")) take("supplierId");
  if (offers.includes("productCategory")) take("productCategoryId");
  if (offers.includes("expenseCategory")) take("expenseCategory");
  if (offers.includes("validUntil")) take("validUntil");
  return kept;
}

export async function buildReport(ctx: TxCtx, kind: ReportKind, params: ReportParams): Promise<ReportDoc> {
  const [business] = await ctx.tx.select().from(businesses).where(eq(businesses.id, ctx.business.id));
  const { name, address, phone, email, taxNumber, isDemo, currency } = business!;
  const range = params.from && params.to ? { from: params.from, to: params.to } : null;
  const facts: ReportDoc["facts"] = [];
  if (params.productCategoryId) {
    const [category] = await ctx.tx.select({ name: productCategories.name }).from(productCategories).where(eq(productCategories.id, params.productCategoryId));
    if (!category) throw new AppError("not_found", "Category not found");
    facts.push({ label: "Category", value: category.name });
  }
  const draft = await BUILDERS[kind](ctx, { ...params, from: params.from ?? "", to: params.to ?? "" });
  return {
    kind, title: reportSpec(kind).title, business: { name, address, phone, email, taxNumber, isDemo }, currency, period: range,
    status: null, parties: [], summary: [], sections: [], totals: [], notes: [], ...draft, facts: [...facts, ...(draft.facts ?? [])],
  };
}
