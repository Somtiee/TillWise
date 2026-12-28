import type { NextRequest } from "next/server";
import { getCtx } from "@/auth/session";
import { type Ctx, hasRole, today } from "@/core/context";
import { toCsv } from "@/core/csv";
import { AppError } from "@/core/errors";
import { formatAmount, type Money } from "@/core/money";
import { runQuery } from "@/core/operations";
import { listStockMovements, productCatalogue } from "@/modules/inventory";
import { listTransactions } from "@/modules/ledger";
import type { Json } from "@/core/operations";
import { respond } from "../../respond";
import { catalogueFilters, ENTRY_LABELS, ledgerFilters, movementFilters, MOVEMENT_LABELS } from "@/app/filters";

const PAGE = 200;
const MAX_ROWS = 20_000;

/** Reads a list page by page through the same query as the screen, so an export holds exactly what the screen lists. */
async function everyRow(ctx: Ctx, query: typeof productCatalogue, input: object): Promise<any[]> {
  const rows: any[] = [];
  for (let page = 1; ; page++) {
    const found = (await runQuery(ctx, query, { ...input, page, pageSize: PAGE })) as unknown as { rows: Json[]; total: number };
    if (found.total > MAX_ROWS) throw new AppError("invalid", `That is ${found.total} rows. Choose fewer dates and export again`);
    rows.push(...found.rows);
    if (!found.rows.length || rows.length >= found.total) return rows;
  }
}

/** GET /api/export/transactions?period=month&type=sale. Takes the same address filters as the page it belongs to. */
export async function GET(request: NextRequest, { params }: RouteContext<"/api/export/[name]">) {
  let file: { name: string; body: string } | null = null;
  const failed = await respond(async () => {
    const ctx = await getCtx();
    const { name } = await params;
    const filters = Object.fromEntries(request.nextUrl.searchParams);
    const amount = (value: Money | undefined) => (value ? formatAmount(value.minor, ctx.business.currency) : "");
    const isManager = hasRole(ctx.role, "manager");
    const { currency } = ctx.business;
    let table: (string | number | null | undefined)[][];
    if (name === "products") {
      const rows = await everyRow(ctx, productCatalogue, catalogueFilters(filters));
      table = [
        ["Name", "Code", "Barcode", "Category", "Unit", `Price (${currency})`, "In stock", "Reorder at", "Status", ...(isManager ? [`Average cost (${currency})`, `Stock value (${currency})`] : [])],
        ...rows.map((row) => [row.name, row.sku, row.barcode, row.category, row.unit, amount(row.price), row.onHand, row.reorderLevel, row.active ? "Active" : "Inactive", ...(isManager ? [amount(row.cost), amount(row.value)] : [])]),
      ];
    } else if (name === "stock-movements") {
      const rows = await everyRow(ctx, listStockMovements, movementFilters(filters, ctx));
      table = [
        ["Date", "Product", "Kind", "Change", "Stock after", "Unit", "Reference", "Reason", "By", ...(isManager ? [`Value at cost (${currency})`] : [])],
        ...rows.map((row) => [row.date, row.product, MOVEMENT_LABELS[row.kind as keyof typeof MOVEMENT_LABELS], row.change, row.after, row.unit, row.reference, row.reason, row.by, ...(isManager ? [amount(row.value)] : [])]),
      ];
    } else if (name === "transactions") {
      const rows = await everyRow(ctx, listTransactions, ledgerFilters(filters, ctx));
      const cell = (row: any, flow: string) => (row.flow === flow ? amount(row.amount) : "");
      table = [
        ["Date", "Type", "Title", "Customer or supplier", "Details", "Reference", `Amount (${currency})`, `Money in (${currency})`, `Money out (${currency})`, `Still owed (${currency})`, "Method", "Account", "Status"],
        ...rows.map((row) => [row.date, ENTRY_LABELS[row.type as keyof typeof ENTRY_LABELS], row.title, row.party, row.detail, row.reference, amount(row.amount), row.status === "voided" ? "" : cell(row, "in"), row.status === "voided" ? "" : cell(row, "out"), amount(row.owed), row.methods.join(" + "), row.account, row.status]),
      ];
    } else {
      throw new AppError("not_found", "There is no such export");
    }
    file = { name: `${ctx.business.isDemo ? "demo-" : ""}${name}-${today(ctx.business.timezone)}.csv`, body: toCsv(table) };
  });
  // Set inside the callback, which the type checker does not follow.
  const made = file as { name: string; body: string } | null;
  if (!made) return failed;
  return new Response(made.body, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${made.name}"`, "cache-control": "private, no-store" } });
}
