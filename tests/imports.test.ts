import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Ctx } from "@/core/context";
import { submitCommand } from "@/core/operations";
import { withTenant } from "@/db/tenant";
import { toCsv } from "@/core/csv";
import { inspectFile } from "@/documents/inspect";
import { readTable } from "@/documents/table";
import { createImport, errorReport } from "@/modules/imports";
import { beginUpload, finishUpload } from "@/modules/documents";
import { xlsxOf } from "./files";
import { addMember, decide, everything, execute, newBusiness, newProduct, query, submit } from "./helpers";

type Row = (string | number | Date | null)[];
/** A real file, read the way an upload is, and turned into a draft import. */
async function start(ctx: Ctx, kind: string, rows: Row[], as: "xlsx" | "csv" = "xlsx"): Promise<string> {
  const bytes = as === "xlsx" ? await xlsxOf([{ sheet: "Data", data: rows }]) : Buffer.from(rows.map((row) => row.map((cell) => (/[,"]/.test(String(cell)) ? `"${cell}"` : (cell ?? ""))).join(",")).join("\n"));
  const { family, mimeType } = inspectFile(`data.${as}`, "", bytes);
  const begun = await submitCommand(ctx, beginUpload, { title: "data", fileName: `data.${as}`, mimeType, sizeBytes: bytes.length, sha256: "a".repeat(64) }, randomUUID());
  const documentId = (begun as any).result.documentId;
  await submitCommand(ctx, finishUpload, { documentId, storageProvider: "local", storageId: randomUUID(), queue: false }, randomUUID());
  const outcome = await submitCommand(ctx, createImport, { documentId, kind, sheets: await readTable(family as "excel", bytes) }, randomUUID());
  return (outcome as any).result.importId;
}
const look = (ctx: Ctx, importId: string, show = "all") => query(ctx, "get_import", { importId, show, pageSize: 200 });
const change = (ctx: Ctx, importId: string, input: object) => execute(ctx, "update_import", { importId, ...input });
const save = async (ctx: Ctx, importId: string) => execute(ctx, "run_import", { importId, version: (await look(ctx, importId)).version });
const PRODUCTS: Row = ["Product Name", "SKU", "Category", "Unit", "Selling Price (₦)", "Cost Price", "Qty", "Reorder level"];

describe("importing products", () => {
  it("maps columns, shows what is wrong, takes corrections, and saves only good rows", async () => {
    const owner = await newBusiness();
    await newProduct(owner, { name: "Sugar", sku: "SUG-1", salePrice: "900", costPrice: "700", openingStock: "4" });
    const id = await start(owner, "products", [
      ["Mama Tunde Stores price list"],
      [],
      PRODUCTS,
      ["Rice 50kg", "RICE-50", "Grains", "bag", "₦68,000.00", 62000, 24, 5],
      ["Beans", "BEAN-1", "grains", "kg", 1800, 1450.5, 80.25, ""],
      ["Sugar", "SUG-1", "", "", 950, 720, 3, ""],
      ["Oil 5L", "OIL-5", "", "tin", "twelve", 9000, 3, ""],
      ["Garri", "GAR-1", "", "", 700, "", 3, ""],
      ["Salt", "SALT", "", "", 200, 150, -4, ""],
      ["Salt fine", "salt", "", "", 200, 150, 4, ""],
      ["TOTAL", "", "", "", 70000, 60000, 140, ""],
    ]);
    const first = await look(owner, id);
    expect(first.settings).toMatchObject({ headerRow: 2, mapping: { name: 0, sku: 1, category: 2, unit: 3, salePrice: 4, costPrice: 5, openingStock: 6, reorderLevel: 7 } });
    expect(first.counts).toEqual({ ready: 3, update: 0, duplicate: 1, error: 4, excluded: 0 });
    const problems = Object.fromEntries(first.rows.map((row: any) => [row.number, row.problems.map((problem: any) => problem.text).join("; ")]));
    expect(problems).toMatchObject({ 6: "Already here: Sugar", 7: 'Selling price: "twelve" is not a number', 8: "Cost price: missing", 9: "In stock now: can't be below zero", 11: expect.stringContaining("looks like a total") });
    expect((await look(owner, id, "error")).total).toBe(4);

    await change(owner, id, { correct: { row: 7, values: { salePrice: "12000" } }, exclude: [11] });
    const second = await look(owner, id);
    expect(second.counts).toEqual({ ready: 4, update: 0, duplicate: 1, error: 2, excluded: 1 });
    // Checking changes nothing.
    expect((await query(owner, "list_products", {})).length ?? (await query(owner, "list_products", {})).rows.length).toBe(1);

    expect(await save(owner, id)).toMatchObject({ created: 4, updated: 0, duplicates: 1, errors: 2, excluded: 1, rows: 8 });
    const { rows } = await query(owner, "product_catalogue", { pageSize: 50 });
    expect(rows.map((row: any) => row.name).sort()).toEqual(["Beans", "Oil 5L", "Rice 50kg", "Salt fine", "Sugar"]);
    const beans = rows.find((row: any) => row.name === "Beans");
    expect(JSON.stringify(beans)).toContain("80.25");
    expect(JSON.stringify(beans)).toContain("1,450.50");
    // Rice 24 × 62,000 + Beans 80.25 × 1,450.50 + Oil 3 × 9,000 + Salt fine 4 × 150 + Sugar 4 × 700, to the kobo.
    expect((await query(owner, "business_summary", everything)).stockValueNow.minor).toBe(24 * 62000_00 + 11640263 + 27000_00 + 600_00 + 2800_00);
    await expect(submit(owner, "run_import", { importId: id, version: second.version })).rejects.toThrow(/already imported/);

    const report = await withTenant({ businessId: owner.business.id, userId: owner.userId }, (tx) => errorReport({ ...owner, tx }, id));
    expect(report.rows).toHaveLength(5);
    expect(report.rows[1]).toEqual([6, "Duplicate", "Already here: Sugar", "Sugar", "SUG-1", "", "", "950", "720", "3", ""]);
    expect(report.rows.map((row) => row[1])).toEqual(["What happened", "Duplicate", "Problem", "Problem", "Left out"]);
  });

  it("can update products that are here, and never touches their stock", async () => {
    const owner = await newBusiness();
    const productId = await newProduct(owner, { name: "Sugar", sku: "SUG-1", openingStock: "4" });
    const id = await start(owner, "products", [PRODUCTS, ["Sugar 1kg", "SUG-1", "Sweet", "", 950, 720, 99, ""], ["Sugar", "", "", "", 1, 1, 1, ""]]);
    await change(owner, id, { onDuplicate: "update" });
    const checked = await look(owner, id);
    expect(checked.counts).toMatchObject({ update: 1, error: 1 });
    expect(await save(owner, id)).toMatchObject({ created: 0, updated: 1 });
    const product = await query(owner, "get_product", { productId });
    expect(JSON.stringify(product)).toContain("Sugar 1kg");
    expect((await query(owner, "list_stock_movements", { productId })).total).toBe(1);
  });

  it("needs a column for every required field, and refuses columns that are not there", async () => {
    const owner = await newBusiness();
    const id = await start(owner, "products", [["A", "B", "C"], ["Rice", 100, 80]]);
    const { missing, version } = await look(owner, id);
    expect(missing).toEqual(["Product name", "Selling price", "Cost price"]);
    await expect(submit(owner, "run_import", { importId: id, version })).rejects.toThrow(/Choose a column/);
    await expect(submit(owner, "update_import", { importId: id, mapping: { name: 9 } })).rejects.toThrow(/no such column/);
    await change(owner, id, { mapping: { name: 0, salePrice: 1, costPrice: 2 } });
    expect((await look(owner, id)).counts.ready).toBe(1);
  });

  it("an approval covers exactly what was shown", async () => {
    const owner = await newBusiness();
    const manager = await addMember(owner, "manager");
    const staff = await addMember(owner, "staff");
    const id = await start(manager, "products", [PRODUCTS, ["Rice", "R", "", "", 10, 5, 1, ""], ["Beans", "B", "", "", 10, 5, 1, ""]]);
    await expect(query(staff, "get_import", { importId: id })).rejects.toThrow();
    const { version } = await look(manager, id);
    const asked = await submit(manager, "run_import", { importId: id, version });
    expect(asked).toMatchObject({ status: "pending_approval", level: "owner", summary: "Import 2 products from data.xlsx" });
    await change(manager, id, { exclude: [3] });
    await expect(decide(owner, asked, "approve")).rejects.toThrow(/has changed/);
    const again = await submit(manager, "run_import", { importId: id, version: (await look(manager, id)).version });
    await decide(owner, again, "approve");
    expect((await look(owner, id)).summary).toMatchObject({ created: 1 });
  });

  it("keeps to its own business", async () => {
    const [mine, theirs] = [await newBusiness(), await newBusiness("Rival")];
    const id = await start(theirs, "customers", [["Name"], ["Ada"]]);
    await expect(look(mine, id)).rejects.toThrow(/not found/);
    await expect(submit(mine, "discard_import", { importId: id })).rejects.toThrow(/not found/);
  });

  it("two people saving the same file at once end with one set of products", async () => {
    const owner = await newBusiness();
    const rows: Row[] = [PRODUCTS, ["Rice", "", "", "", 10, 5, 1, ""], ["Beans", "", "", "", 10, 5, 1, ""]];
    const [a, b] = [await start(owner, "products", rows), await start(owner, "products", rows)];
    const results = await Promise.allSettled([save(owner, a), save(owner, b)]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect((await query(owner, "product_catalogue", {})).total).toBe(2);
  });
});

describe("importing other records", () => {
  it("opening stock goes in once, only for products without history", async () => {
    const owner = await newBusiness();
    const empty = await newProduct(owner, { name: "Rice", sku: "R1", openingStock: "0" });
    await newProduct(owner, { name: "Beans", openingStock: "5" });
    const id = await start(owner, "opening_stock", [["Item", "Quantity", "Unit cost"], ["R1", "12.5", 1200], ["Beans", 3, ""], ["Yam", 3, ""], ["rice", 1, ""]]);
    const { rows, counts } = await look(owner, id);
    expect(counts).toMatchObject({ ready: 1, error: 3 });
    expect(rows.map((row: any) => row.problems[0]?.text ?? "")).toEqual(["", expect.stringContaining("already has stock records"), expect.stringContaining("not in your products"), expect.stringContaining("already on row 2")]);
    await save(owner, id);
    const product = JSON.stringify(await query(owner, "get_product", { productId: empty }));
    expect(product).toContain("12.5");
    expect(product).toContain("1,200.00");
  });

  it("customers and suppliers: finds the same person by phone, email or name", async () => {
    const owner = await newBusiness();
    await execute(owner, "create_customer", { name: "Ada Obi", phone: "+234 803 123 4567" });
    const id = await start(owner, "customers", [["Customer name", "Phone number", "E-mail"], ["Ada", "0803-123-4567", ""], ["ADA OBI", "", ""], ["Bola", "0805 000 0001", "bola@example.com"], ["Bola 2", "", "BOLA@example.com"], ["Chi", "", "not an email"], ["Dayo", "", ""]], "csv");
    expect((await look(owner, id)).rows.map((row: any) => row.status)).toEqual(["duplicate", "duplicate", "ready", "duplicate", "error", "ready"]);
    await change(owner, id, { allow: [2] });
    expect(await save(owner, id)).toMatchObject({ created: 3, duplicates: 2, errors: 1 });
    expect((await query(owner, "list_customers", {})).map((row: any) => row.name).sort()).toEqual(["Ada", "Ada Obi", "Bola", "Dayo"]);
    const vendors = await start(owner, "suppliers", [["Vendor", "Contact person", "Terms"], ["Northgate", "Bisi", "30 days"]], "csv");
    await save(owner, vendors);
    expect((await query(owner, "list_suppliers", {}))[0]).toMatchObject({ name: "Northgate" });
  });

  const SALES: Row = ["Date", "Receipt No", "Customer", "Item", "Qty", "Price", "Amount paid", "Payment method"];
  it("past sales count in totals and debts, and move no stock or account money", async () => {
    const owner = await newBusiness();
    const productId = await newProduct(owner, { name: "Rice", openingStock: "10", salePrice: "1500", costPrice: "1000" });
    await newProduct(owner, { name: "Beans", openingStock: "10", salePrice: "800", costPrice: "500" });
    const { customerId } = await execute(owner, "create_customer", { name: "Ada" });
    const before = await query(owner, "business_summary", everything);
    const rows: Row[] = [
      SALES,
      [new Date("2026-03-05T00:00:00Z"), "R-1", "Ada", "Rice", 4, 1500, 5000, "Bank transfer"],
      [new Date("2026-03-05T00:00:00Z"), "R-1", "", "Beans", 2, 800, "", ""],
      ["25/03/2026", "", "", "Rice", 1, 1400, "", "cash"],
      ["2026-03-26", "", "", "Rice", 1, 1400, 500, "cash"],
      ["2099-01-01", "", "", "Rice", 1, 1400, "", ""],
      ["2026-03-27", "R-3", "Ada", "Rice", 1, 1400, "", ""],
      ["2026-03-28", "R-3", "Ada", "Unknown thing", 1, 1400, "", ""],
    ];
    const id = await start(owner, "sales", rows);
    const checked = await look(owner, id);
    expect(checked).toMatchObject({ records: 2, counts: { ready: 3, error: 4 }, settings: { dateOrder: "dmy" } });
    expect(await save(owner, id)).toMatchObject({ created: 2, errors: 4 });

    const after = await query(owner, "business_summary", everything);
    expect(after.salesCount).toBe(2);
    expect(after.revenue.minor).toBe((4 * 1500 + 2 * 800 + 1400) * 100);
    expect(after.costOfGoods.minor).toBe((4 * 1000 + 2 * 500 + 1000) * 100);
    expect(after.cashIn.minor).toBe((5000 + 1400) * 100);
    expect(after.customersOweNow.minor).toBe(2600_00);
    expect(after.cashHeldNow).toEqual(before.cashHeldNow);
    expect(after.stockValueNow).toEqual(before.stockValueNow);
    expect((await query(owner, "list_stock_movements", { productId })).total).toBe(1);

    // They open, they show where the money came from, and voiding one puts nothing on the shelf.
    const [sale] = (await query(owner, "list_sales", { ...everything, customerId }));
    const opened = await query(owner, "get_sale", { saleId: sale.id });
    expect(opened).toMatchObject({ imported: true, reference: "R-1", paidState: "part_paid", payments: [{ account: null, method: "transfer" }] });
    expect(await query(owner, "get_transaction", { type: "payment", id: opened.payments[0].id })).toMatchObject({ facts: expect.arrayContaining([{ label: "Received into", value: "Imported from older records" }]) });
    await execute(owner, "record_sale_payment", { saleId: sale.id, amount: "2600", method: "cash" });
    expect((await query(owner, "business_summary", everything)).cashHeldNow.minor).toBe(before.cashHeldNow.minor + 2600_00);

    // The same file again: every sale is recognised.
    const again = await start(owner, "sales", rows);
    expect(await look(owner, again)).toMatchObject({ records: 0, counts: { ready: 0, duplicate: 3 } });
    await expect(save(owner, again)).rejects.toThrow(/nothing to import/);
    await execute(owner, "void_sale", { saleId: sale.id, reason: "Imported by mistake" });
    expect((await query(owner, "list_stock_movements", { productId })).total).toBe(1);
    // A voided one may come back in.
    expect((await look(owner, again)).counts).toMatchObject({ ready: 2, duplicate: 1 });
  });

  it("notices a past sale that is already recorded by hand, and takes it only when told to", async () => {
    const owner = await newBusiness();
    const productId = await newProduct(owner, { name: "Rice" });
    const { number } = await execute(owner, "record_sale", { items: [{ productId, quantity: "1" }], payment: { method: "cash" } });
    const { today } = await import("@/core/context");
    const id = await start(owner, "sales", [SALES, [today("Africa/Lagos"), "", "", "Rice", 1, 1500, "", "cash"]]);
    expect((await look(owner, id)).rows[0]).toMatchObject({ status: "duplicate", problems: [{ text: `Sale ${number} has the same day, customer and total` }] });
    await change(owner, id, { allow: [2] });
    expect(await save(owner, id)).toMatchObject({ created: 1 });
    expect((await query(owner, "business_summary", everything)).salesCount).toBe(2);
  });

  it("past expenses use the business's own categories, and are not taken twice", async () => {
    const owner = await newBusiness();
    const [category] = await query(owner, "list_expense_categories");
    const rows: Row[] = [["Date", "Description", "Amount", "Category", "Mode of payment"], ["5 March 2026", "Generator diesel", "45,000", category.name, "Cash"], ["05/03/2026", "Generator diesel", 45000, category.name, "cash"], ["2026-03-06", "Fees", 100, "Moon travel", ""], ["2026-03-07", "Snacks", 300, "", "POS"]];
    const id = await start(owner, "expenses", rows, "xlsx");
    expect((await look(owner, id)).rows.map((row: any) => row.status)).toEqual(["ready", "duplicate", "error", "ready"]);
    const before = await query(owner, "business_summary", everything);
    await save(owner, id);
    const after = await query(owner, "business_summary", everything);
    expect(after.expenses.minor).toBe(45_300_00);
    expect(after.cashHeldNow).toEqual(before.cashHeldNow);
    expect(await query(owner, "list_expenses", everything)).toHaveLength(2);
    expect((await look(owner, await start(owner, "expenses", rows))).counts.ready).toBe(0);
  });

  it("two thousand rows go in as one, quickly", async () => {
    const owner = await newBusiness();
    const rows: Row[] = [PRODUCTS, ...Array.from({ length: 2000 }, (_, index): Row => [`Item ${index}`, `C${index}`, "Bulk", "", 100 + index, 50, 2, ""])];
    const id = await start(owner, "products", rows, "csv");
    const began = Date.now();
    expect(await save(owner, id)).toMatchObject({ created: 2000 });
    expect(Date.now() - began).toBeLessThan(15_000);
    expect((await query(owner, "business_summary", everything)).stockValueNow.minor).toBe(2000 * 2 * 50_00);
  }, 30_000);
});

it("a report opened in a spreadsheet can't run what someone typed", () => {
  expect(toCsv([["=1+1", "@cmd", "-5", "+x"]])).toBe("\uFEFF'=1+1,'@cmd,-5,'+x\r\n");
});
