/** Reports against a real database: every total is checked with SQL or business_summary, and every file is read back. */
import { mkdtempSync, rmSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import readExcelFile from "read-excel-file/node";
import { type Ctx, today } from "@/core/context";
import { withTenant } from "@/db/tenant";
import { readerFor } from "@/documents/read";
import { savedReport } from "@/modules/reports";
import { periodBefore } from "@/reports/build";
import { type ReportFormat, REPORT_KINDS, type ReportParams } from "@/reports/catalogue";
import type { ReportDoc } from "@/reports/doc";
import { reportFile } from "@/reports/file";
import { keepReport } from "@/reports/keep";
import { PNG } from "./files";
import { addMember, execute, newBusiness, newProduct, query, submit } from "./helpers";

const day = (ago: number) => today("Africa/Lagos", new Date(Date.now() - ago * 86_400_000));
const [from, to] = [day(20), day(0)];
const cash = { method: "cash" };

let owner: Ctx;
let ids: Record<"rice" | "oil" | "soap" | "ada" | "bola" | "mill" | "farm" | "part" | "paid" | "voided" | "payment" | "refunded" | "order" | "draft" | "quoteA" | "quoteB", string>;

const all = async <T extends Record<string, unknown>>(statement: ReturnType<typeof sql>, ctx = owner) =>
  withTenant({ businessId: ctx.business.id, userId: ctx.userId }, async (tx) => (await tx.execute<T>(statement)).rows);
const amount = async (statement: ReturnType<typeof sql>) => Number(Object.values((await all(statement))[0]!)[0]);

const make = async (kind: string, params: ReportParams = {}, options: object = {}, ctx = owner): Promise<{ reportId: string; reference: string; revision: number }> => execute(ctx, "generate_report", { kind, params, options });
const docOf = async (kind: string, params: ReportParams = {}, options: object = {}): Promise<ReportDoc> => (await query(owner, "get_report", { reportId: (await make(kind, params, options)).reportId })).doc;
const fileOf = async (reportId: string, format: ReportFormat, ctx = owner) => reportFile(await withTenant({ businessId: ctx.business.id, userId: ctx.userId }, (tx) => savedReport({ ...ctx, tx }, reportId)), format);
const pagesOf = async (bytes: Buffer) => (await readerFor("pdf")!.read(bytes)).map((page) => page.text).join("\n");
const textOf = async (bytes: Buffer) => (await pagesOf(bytes)).replace(/\s+/g, " ");
const part = (doc: ReportDoc, key: string) => doc.sections.find((section) => section.key === key)!;
const total = (doc: ReportDoc, key: string, name: string) => { const section = part(doc, key); return section.totals?.[section.columns.findIndex((column) => column.key === name)] ?? 0; };
const headline = (doc: ReportDoc, label: string) => [...doc.summary, ...doc.totals].find((item) => item.label === label)?.value;

let dir: string;
beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "tillwise-reports-"));
  vi.stubEnv("STORAGE_DIR", dir);
  vi.stubEnv("STORAGE_PROVIDER", "local");

  owner = await newBusiness("Ọlá & Sons");
  const id = async (name: string, input: object, key: string) => (await execute(owner, name, input))[key] as string;
  const rice = await newProduct(owner, { name: "Rice", openingStock: "50", reorderLevel: "5" });
  const oil = await newProduct(owner, { name: "Palm oil", unit: "litre", salePrice: "850.50", costPrice: "600", openingStock: "12.5", reorderLevel: "10" });
  const soap = await newProduct(owner, { name: "=Soap", unit: "bar", salePrice: "333.33", costPrice: "200", openingStock: "0", reorderLevel: "3" });
  await execute(owner, "create_tax_rate", { name: "VAT", rate: "7.5" });
  const ada = await id("create_customer", { name: "Ada Okafor", phone: "0801 000 0000", termsDays: 7 }, "customerId");
  const bola = await id("create_customer", { name: "Bola" }, "customerId");
  const mill = await id("create_supplier", { name: "Kano Mill", phone: "0802 000 0000", termsDays: 14 }, "supplierId");
  const farm = await id("create_supplier", { name: "Farm" }, "supplierId");
  const sell = (input: object) => id("record_sale", input, "saleId");
  await sell({ items: [{ productId: rice, quantity: "2" }], customerId: ada, occurredOn: day(40) });
  const paid = await sell({ items: [{ productId: rice, quantity: "3" }, { productId: oil, quantity: "1.25" }], discount: "777", payment: cash, occurredOn: day(15) });
  const partSale = await sell({ items: [{ productId: oil, quantity: "4" }], customerId: ada, payment: { method: "transfer", amount: "1000" }, occurredOn: day(10) });
  await sell({ items: [{ productId: rice, quantity: "1" }], customerId: bola, occurredOn: day(9) });
  const voided = await sell({ items: [{ productId: rice, quantity: "5" }], customerId: ada, occurredOn: day(8) });
  await execute(owner, "void_sale", { saleId: voided, reason: "Entered twice" });
  const refunded = await sell({ items: [{ productId: rice, quantity: "4" }], discount: "500", payment: cash, occurredOn: day(5) });
  const [line] = (await query(owner, "get_sale", { saleId: refunded })).items;
  await execute(owner, "return_sale", { saleId: refunded, items: [{ saleItemId: line.id, quantity: "1" }], reason: "Torn bag", refund: cash });
  const payment = await id("record_customer_payment", { customerId: ada, amount: "2500", method: "transfer", reference: "TRF-9" }, "paymentId");
  const purchase = await id("receive_stock", { supplierId: mill, reference: "KM-1", items: [{ productId: rice, quantity: "10", unitCost: "1100" }], receivedOn: day(12) }, "purchaseId");
  await execute(owner, "pay_supplier", { supplierId: mill, purchaseId: purchase, amount: "4000", method: "cash" });
  await execute(owner, "record_expense", { category: "transport", description: "Van", amount: "1200", method: "cash", occurredOn: day(6) });
  await execute(owner, "record_expense", { category: "rent", description: "Shop", amount: "5000", method: "transfer", occurredOn: day(30) });
  await execute(owner, "record_stock_loss", { productId: oil, quantity: "0.5", reason: "Leaked" });
  const order = await id("create_purchase_order", { supplierId: mill, items: [{ productId: rice, quantity: "20", unitCost: "1050" }], deliveryFee: "300", expectedOn: day(-5), paymentTerms: "14 days" }, "orderId");
  const draft = await id("save_sale_draft", { label: "For Ada", sale: { customerId: ada, items: [{ productId: rice, quantity: "10", unitPrice: "1450" }], discount: "500" } }, "draftId");
  const quote = (supplierId: string, unitCost: string) => id("save_quotation", { supplierId, quotedOn: day(3), deliveryDays: 2, items: [{ productId: rice, description: "Rice", unit: "bag", quantity: "10", unitCost }] }, "quotationId");
  ids = { rice, oil, soap, ada, bola, mill, farm, part: partSale, paid, voided, payment, refunded, order, draft, quoteA: await quote(mill, "1000"), quoteB: await quote(farm, "990") };
}, 60_000);
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

const PARAMS = (): Record<string, ReportParams> => ({
  daily_sales: { from: day(15) }, customer_statement: { customerId: ids.ada, from, to }, customer_balance_statement: { customerId: ids.ada }, supplier_statement: { supplierId: ids.mill, from, to },
  quotation_comparison: { quotationIds: [ids.quoteA, ids.quoteB] }, sales_invoice: { saleId: ids.part }, payment_receipt: { paymentId: ids.payment }, purchase_order: { orderId: ids.order }, customer_quotation: { draftId: ids.draft, validUntil: day(-14) },
});

describe("the figures", () => {
  it("agree with business_summary for the same days", async () => {
    const summary = await query(owner, "business_summary", { from, to });
    const monthly = await docOf("monthly_summary", { from, to });
    expect(headline(monthly, "Net sales")).toBe(summary.revenue.minor);
    expect(headline(monthly, "Net profit")).toBe(summary.netProfit.minor);
    const income = await docOf("income_expense", { from, to });
    expect(total(income, "income", "amount")).toBe(summary.grossProfit.minor);
    expect(total(income, "result", "amount")).toBe(summary.netProfit.minor);
    expect(total(income, "expenses", "amount")).toBe(summary.expenses.minor);
    const weekly = await docOf("weekly_sales", { from, to });
    for (const key of ["days", "products"]) expect(total(weekly, key, "revenue"), key).toBe(summary.revenue.minor);
    const products = await docOf("product_performance", { from, to });
    expect(total(products, "products", "revenue")).toBe(summary.revenue.minor);
    expect(total(products, "products", "cost")).toBe(summary.costOfGoods.minor);
    expect(total(products, "products", "profit")).toBe(summary.grossProfit.minor);
    const cashFlow = await docOf("cash_flow", { from, to });
    expect(total(cashFlow, "payments", "amount")).toBe(summary.cashIn.minor);
    expect(total(cashFlow, "out", "amount")).toBe(summary.cashOut.minor);
    expect(total(cashFlow, "accounts", "closing")).toBe(summary.cashHeldNow.minor);
    expect(total(cashFlow, "accounts", "opening")).toBe(summary.cashHeldNow.minor - summary.netCash.minor);
    expect(total(await docOf("stock_valuation"), "products", "value")).toBe(summary.stockValueNow.minor);
    expect(headline(await docOf("customer_balances"), "Owed to you")).toBe(summary.customersOweNow.minor);
    expect(headline(await docOf("supplier_payables"), "You owe")).toBe(summary.suppliersOwedNow.minor);
  });

  it("agree with sums taken straight from the tables", async () => {
    const daily = await docOf("daily_sales", { from: day(15) });
    expect(total(daily, "sales", "total")).toBe(await amount(sql`select sum(total_minor) from sales where status = 'posted' and occurred_on = ${day(15)}`));
    expect(part(daily, "sales").rows).toHaveLength(1);
    const bought = await docOf("supplier_purchases", { from, to });
    expect(total(bought, "deliveries", "total")).toBe(await amount(sql`select sum(total_minor) from purchases where status = 'received'`));
    const moved = await docOf("stock_movements", { from, to });
    expect(part(moved, "movements").rows).toHaveLength(await amount(sql`select count(*) from stock_movements where occurred_on between ${from} and ${to}`));
    const stock = await docOf("current_stock");
    const onHand = await all<{ name: string; q: string }>(sql`select p.name, sum(m.delta_milli) q from products p join stock_movements m on m.product_id = p.id group by p.name order by lower(p.name)`);
    for (const { name, q } of onHand) expect(part(stock, "stock").rows.find((row) => row[0] === name)![3], name).toBe(Number(q));
    expect(part(await docOf("low_stock"), "low").rows.map((row) => row[0])).toEqual(expect.arrayContaining(["=Soap", "Palm oil"]));
    const activity = await docOf("customer_activity", { from, to });
    expect(total(activity, "customers", "bought")).toBe(await amount(sql`select sum(total_minor) from sales where status = 'posted' and occurred_on between ${from} and ${to}`));
  });

  it("run a statement up to the balance in the records, leaving voided sales out", async () => {
    const statement = await docOf("customer_statement", { customerId: ids.ada, from, to });
    const owed = await amount(sql`select balance_minor from customer_balances where customer_id = ${ids.ada}`);
    expect(part(statement, "entries").totals!.at(-1)).toBe(owed);
    expect(headline(statement, "Balance due")).toBe(owed);
    expect(headline(statement, "Brought forward")).toBe(await amount(sql`select total_minor from sales where customer_id = ${ids.ada} and occurred_on = ${day(40)}`));
    expect(part(statement, "entries").rows).toHaveLength(4);
    const supplier = await docOf("supplier_statement", { supplierId: ids.mill, from, to });
    expect(headline(supplier, "You owe")).toBe(await amount(sql`select balance_minor from supplier_balances where supplier_id = ${ids.mill}`));
    const unpaid = await docOf("customer_balance_statement", { customerId: ids.ada });
    expect(headline(unpaid, "Balance due")).toBe(owed);
  });

  it("write a sale, a payment, an order and an offer as they were recorded", async () => {
    const invoice = await docOf("sales_invoice", { saleId: ids.part });
    const [sale] = await all<{ total_minor: string }>(sql`select total_minor from sales where id = ${ids.part}`);
    expect(invoice.totals.filter((item) => item.label !== "Balance due" && item.label !== "Total" && item.label !== "Paid").reduce((sum, item) => sum + Number(item.value), 0)).toBe(Number(sale!.total_minor));
    expect(headline(invoice, "Balance due")).toBe(await amount(sql`select outstanding_minor from sale_balances where sale_id = ${ids.part}`));
    expect(invoice.status).toEqual({ label: "Part paid", tone: "warn" });
    expect((await docOf("sales_invoice", { saleId: ids.voided })).status!.label).toBe("Cancelled");
    expect(headline(await docOf("sales_invoice", { saleId: ids.refunded }), "Balance due")).toBe(0);
    const receipt = await docOf("payment_receipt", { paymentId: ids.payment });
    expect(headline(receipt, "Amount received")).toBe(2500_00);
    expect(part(receipt, "settled").rows.reduce((sum, row) => sum + Number(row[3]), 0)).toBe(2500_00);
    const order = await docOf("purchase_order", { orderId: ids.order });
    expect(headline(order, "Total")).toBe(21_300_00);
    expect(order.status!.label).toBe("Draft, not approved");
    const offer = await docOf("customer_quotation", { draftId: ids.draft, validUntil: day(-14) });
    expect(headline(offer, "Total")).toBe(15_050_00);
    expect(offer.notes[0]).toContain("not an invoice");
  });

  it("compare a month with the whole month before, and any other days with as many before them", () => {
    expect(periodBefore({ from: "2026-03-01", to: "2026-03-31" })).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(periodBefore({ from: "2026-03-01", to: "2026-03-30" })).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(periodBefore({ from: "2026-03-01", to: "2026-03-10" })).toEqual({ from: "2026-02-01", to: "2026-02-10" });
    expect(periodBefore({ from: "2026-03-09", to: "2026-03-15" })).toEqual({ from: "2026-03-02", to: "2026-03-08" });
  });
});

describe("the files", () => {
  it("are real PDF, XLSX and CSV files for every kind", async () => {
    for (const kind of REPORT_KINDS) {
      const { reportId, reference } = await make(kind, PARAMS()[kind] ?? {});
      const pdf = await fileOf(reportId, "pdf");
      expect(pdf.bytes.subarray(0, 5).toString(), kind).toBe("%PDF-");
      const text = await textOf(pdf.bytes);
      for (const words of [reference, "Ọlá & Sons", "TILLWISE", "Page 1 of"]) expect(text, `${kind} ${words}`).toContain(words);
      const sheets = (await readExcelFile((await fileOf(reportId, "xlsx")).bytes)) as unknown as { sheet: string; data: unknown[][] }[];
      expect(sheets[0]!.sheet, kind).toBe("Summary");
      expect(sheets.length, kind).toBeGreaterThan(1);
      expect((await fileOf(reportId, "csv")).bytes.length, kind).toBeGreaterThan(20);
    }
  }, 60_000);

  it("carry the same amounts as the records, as numbers in the spreadsheet and as money in the PDF", async () => {
    const summary = await query(owner, "business_summary", { from, to });
    const { reportId } = await make("monthly_summary", { from, to });
    const text = await textOf((await fileOf(reportId, "pdf")).bytes);
    // A long name is cut short, so it never runs into the line below.
    expect(text).toMatch(/Made .+ by [\w-]{20,}(@example\.test|\S*…)/);
    for (const name of ["revenue", "grossProfit", "expenses", "netProfit"]) expect(text, name).toContain(summary[name].display);
    const sheets = (await readExcelFile((await fileOf(reportId, "xlsx")).bytes)) as unknown as { sheet: string; data: unknown[][] }[];
    const results = sheets.find((sheet) => sheet.sheet === "Results")!.data;
    expect(results[0]).toEqual(["Line", "This period (NGN)", "Period before (NGN)", "Change (NGN)"]);
    expect(results.find((row) => row[0] === "Net sales")![1]).toBeCloseTo(summary.revenue.minor / 100, 2);
    const days = sheets.find((sheet) => sheet.sheet === "Day by day")!.data;
    expect(days[1]![0]).toBeInstanceOf(Date);
  });

  it("cannot run a formula hidden in a product's name", async () => {
    const { reportId } = await make("current_stock");
    expect((await fileOf(reportId, "csv")).bytes.toString()).toContain("'=Soap");
    const [, stock] = (await readExcelFile((await fileOf(reportId, "xlsx")).bytes)) as unknown as { data: unknown[][] }[];
    expect(stock!.data.some((row) => row[0] === "=Soap")).toBe(true);
  });

  it("repeat the headings and number the pages when a table is long", async () => {
    const ctx = await newBusiness("Long List");
    await execute(ctx, "create_product", { name: "First", unit: "piece", salePrice: "1", costPrice: "1", openingStock: "1" });
    for (let index = 0; index < 60; index++) await newProduct(ctx, { name: `Product ${String(index).padStart(2, "0")}` });
    const { reportId } = await make("current_stock", {}, {}, ctx);
    const pages = await pagesOf((await fileOf(reportId, "pdf", ctx)).bytes);
    expect(pages).toContain("Page 1 of 3");
    expect(pages.match(/Low level/g)!.length).toBeGreaterThanOrEqual(2);
    for (const name of ["Product 00", "Product 30", "Product 59"]) expect(pages.split(name)).toHaveLength(2);
  }, 30_000);

  it("print the business's logo and details, and survive a logo that is broken", async () => {
    await execute(owner, "update_business_details", { address: "12 Balogun Street, Lagos", phone: "0803 111 2222", email: "shop@example.test", taxNumber: "TIN-1" });
    await execute(owner, "set_business_logo", { image: PNG.toString("base64") });
    await expect(submit(owner, "set_business_logo", { image: Buffer.from("GIF89a").toString("base64") })).rejects.toThrow(/PNG or JPEG/);
    const { reportId } = await make("sales_invoice", { saleId: ids.paid });
    const saved = await withTenant({ businessId: owner.business.id, userId: owner.userId }, (tx) => savedReport({ ...owner, tx }, reportId));
    expect(saved.logo).toEqual(PNG);
    const text = await textOf((await reportFile(saved, "pdf")).bytes);
    for (const words of ["12 Balogun Street, Lagos", "0803 111 2222", "shop@example.test", "TIN-1", "Walk-in customer"]) expect(text).toContain(words);
    const broken = await reportFile({ ...saved, logo: Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]) }, "pdf");
    expect(await textOf(broken.bytes)).toContain("Ọlá & Sons");
  });

  it("leave out what was not wanted, and write dates and money the way that was chosen", async () => {
    const { reportId } = await make("income_expense", { from, to }, { hiddenSections: ["expenses", "summary"], hiddenColumns: ["categories.category"], dateStyle: "iso", moneyStyle: "code" });
    const { doc } = await query(owner, "get_report", { reportId });
    expect(doc.sections.map((section: { key: string }) => section.key)).toEqual(["income", "categories", "result"]);
    expect(part(doc, "categories").columns.map((column) => column.key)).toEqual(["amount"]);
    expect(doc.summary).toEqual([]);
    const text = await textOf((await fileOf(reportId, "pdf")).bytes);
    expect(text).toContain(`${from} to ${to}`);
    expect(text).toMatch(/NGN \d/);
    expect(text).not.toContain("Van");
  });
});

describe("what was made before", () => {
  it("keeps every copy as it was and says when the records have moved on", async () => {
    const customerId = (await execute(owner, "create_customer", { name: "Chi" })).customerId;
    const { saleId } = await execute(owner, "record_sale", { items: [{ productId: ids.rice, quantity: "1" }], customerId });
    const first = await make("sales_invoice", { saleId });
    const { number } = await query(owner, "get_sale", { saleId });
    expect(first).toMatchObject({ reference: `INV-${String(number).padStart(6, "0")}`, revision: 1 });
    expect((await query(owner, "get_report", { reportId: first.reportId })).records).toBe("same");
    await execute(owner, "record_sale_payment", { saleId, method: "cash" });
    const stale = await query(owner, "get_report", { reportId: first.reportId });
    expect(stale).toMatchObject({ records: "changed", doc: { status: { label: "Unpaid" } } });
    const second = await make("sales_invoice", { saleId });
    expect(second).toMatchObject({ reference: first.reference, revision: 2 });
    const [stockThen, stockNow] = [await make("current_stock"), await make("current_stock")];
    expect(stockNow.revision).toBe(1);
    expect(stockNow.reference).not.toBe(stockThen.reference);
    const { rows } = await query(owner, "list_reports", { subjectId: saleId });
    expect(rows.map((row: any) => [row.revision, row.latest, row.subject])).toEqual([[2, true, "Chi"], [1, false, "Chi"]]);
  });

  it("never gives two papers one number, even when they are made at the same moment", async () => {
    const made = await Promise.all([ids.ada, ids.bola, ids.ada, ids.bola].map((customerId) => make("customer_balance_statement", { customerId, }, { dateStyle: "iso" })));
    expect(new Set(made.map((item) => `${item.reference}/${item.revision}`)).size).toBe(4);
    const twice = await Promise.all([1, 2].map(() => make("purchase_order", { orderId: ids.order })));
    expect(new Set(twice.map((item) => item.revision)).size).toBe(2);
  });

  it("goes into the vault once, linked to its record", async () => {
    const { reportId, reference } = await make("sales_invoice", { saleId: ids.paid });
    const { documentId } = await keepReport(owner, reportId, randomUUID());
    expect(await keepReport(owner, reportId, randomUUID())).toEqual({ documentId });
    const document = await query(owner, "get_document", { documentId });
    expect(document).toMatchObject({ origin: "generated", category: "sales_invoice", reference, status: "linked" });
    expect(document.links).toHaveLength(1);
    const { reportId: statement } = await make("customer_statement", { customerId: ids.ada, from, to });
    const filed = await query(owner, "get_document", { documentId: (await keepReport(owner, statement, randomUUID())).documentId });
    expect(filed.customer.name).toBe("Ada Okafor");
  });
});

describe("who may see them", () => {
  it("lets staff make invoices and receipts, and nothing that shows costs or what people owe", async () => {
    const staff = await addMember(owner, "staff");
    await make("sales_invoice", { saleId: ids.part }, {}, staff);
    await make("payment_receipt", { paymentId: ids.payment }, {}, staff);
    for (const kind of ["monthly_summary", "stock_valuation", "purchase_order", "customer_statement"]) await expect(submit(staff, "generate_report", { kind, params: PARAMS()[kind] ?? {} }), kind).rejects.toThrow(/manager/);
    await expect(query(staff, "preview_report", { kind: "cash_flow" })).rejects.toThrow(/manager/);
    const { reportId } = await make("cash_flow");
    await expect(query(staff, "get_report", { reportId })).rejects.toThrow(/not found/);
    await expect(fileOf(reportId, "pdf", staff)).rejects.toThrow(/not found/);
    const { rows } = await query(staff, "list_reports", { pageSize: 200 });
    expect(new Set(rows.map((row: any) => row.kind))).toEqual(new Set(["sales_invoice", "payment_receipt", "customer_quotation"]));
    await expect(submit(await addMember(owner, "manager"), "update_business_details", { phone: "1" })).rejects.toThrow(/owner/);
  });

  it("never crosses into another business", async () => {
    const other = await newBusiness("Other");
    const { reportId } = await make("sales_invoice", { saleId: ids.part });
    await expect(query(other, "get_report", { reportId })).rejects.toThrow(/not found/);
    await expect(fileOf(reportId, "pdf", other)).rejects.toThrow(/not found/);
    for (const [kind, params] of Object.entries(PARAMS()).filter(([kind]) => kind !== "daily_sales")) await expect(submit(other, "generate_report", { kind, params }), kind).rejects.toThrow(/not found/i);
    expect((await query(other, "list_reports")).total).toBe(0);
    expect(total(await (async () => (await query(other, "preview_report", { kind: "supplier_purchases", params: { from, to, supplierId: undefined } })).doc)(), "deliveries", "total")).toBe(0);
  });

  it("asks for what is missing and refuses days that have not come", async () => {
    await expect(submit(owner, "generate_report", { kind: "customer_statement" })).rejects.toThrow(/Choose a customer/);
    await expect(submit(owner, "generate_report", { kind: "quotation_comparison", params: { quotationIds: [ids.quoteA] } })).rejects.toThrow(/two quotations/);
    await expect(submit(owner, "generate_report", { kind: "cash_flow", params: { from: day(-1), to: day(-3) } })).rejects.toThrow(/up to today/);
    await expect(submit(owner, "generate_report", { kind: "cash_flow", params: { from: day(1), to: day(3) } })).rejects.toThrow(/after the last/);
    expect((await docOf("cash_flow", { from, to: day(-3) })).period).toEqual({ from, to });
  });
});
