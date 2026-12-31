/**
 * What a proposed change would do, shown to the person who has to confirm it. Nothing here is predicted: the command is
 * really run inside a savepoint, the balances before and after are compared, and all of it is undone. So the preview uses
 * the same arithmetic as the change itself, and a proposal that could not work is refused before anyone is asked.
 */
import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { Ctx, TxCtx } from "./context";
import { can } from "./permissions";
import { formatQuantity, money, safeInteger } from "./money";

export interface PreviewChange {
  label: string;
  kind: "money" | "stock";
  /** Missing where only the difference means something, such as "Sales". */
  before?: string;
  after?: string;
  change: string;
  up: boolean;
  href?: string;
  /** Balances and costs are between the owner and the managers. */
  managers?: true;
}

export interface PreviewRecord {
  label: string;
  type: string;
  href?: string;
}

export interface Preview {
  records: PreviewRecord[];
  changes: PreviewChange[];
  /** Some changes are left out because this person's role does not see them. */
  partial?: true;
}

/** Leaves out what this person's role does not see elsewhere. */
export function visiblePreview(ctx: Pick<Ctx, "role" | "permissions">, preview: Preview | null): Preview | null {
  if (!preview || can(ctx, "see_finances")) return preview;
  const changes = preview.changes.filter((change) => !change.managers);
  return { ...preview, changes, ...(changes.length < preview.changes.length && { partial: true as const }) };
}

type Balances = Map<string, number>;
const BALANCES = {
  account: sql`select account_id as id, balance_minor as value from account_balances`,
  customer: sql`select customer_id as id, balance_minor as value from customer_balances`,
  supplier: sql`select supplier_id as id, balance_minor as value from supplier_balances`,
  product: sql`select product_id as id, sum(delta_milli) as value from stock_movements group by product_id`,
  total: sql`
    select 'sales' as id, coalesce(sum(total_minor), 0) as value from sales where status = 'posted'
    union all select 'returns', coalesce(sum(total_minor), 0) from sale_returns where status = 'posted'
    union all select 'expenses', coalesce(sum(amount_minor), 0) from expenses where status = 'posted'`,
} satisfies Record<string, SQL>;
type Kind = keyof typeof BALANCES;
const KINDS = Object.keys(BALANCES) as Kind[];

async function snapshot(ctx: TxCtx): Promise<Record<Kind, Balances>> {
  const found = {} as Record<Kind, Balances>;
  for (const kind of KINDS) {
    const { rows } = await ctx.tx.execute<{ id: string; value: string }>(BALANCES[kind]);
    found[kind] = new Map(rows.map((row) => [row.id, safeInteger(row.value)]));
  }
  return found;
}

const LABELS: Record<Exclude<Kind, "total">, (name: string) => string> = {
  account: (name) => `Money in ${name}`,
  customer: (name) => `${name} owes`,
  supplier: (name) => `Owed to ${name}`,
  product: (name) => `${name} in stock`,
};
const TOTALS: Record<string, string> = { sales: "Sales", returns: "Goods returned", expenses: "Expenses" };

const LINKS: Record<string, { type: string; table: SQL; label: SQL; href?: (id: string) => string }> = {
  customerId: { type: "Customer", table: sql`customers`, label: sql`name`, href: (id) => `/customers/${id}` },
  supplierId: { type: "Supplier", table: sql`suppliers`, label: sql`name`, href: (id) => `/suppliers/${id}` },
  productId: { type: "Product", table: sql`products`, label: sql`name`, href: (id) => `/inventory/${id}` },
  saleId: { type: "Sale", table: sql`sales`, label: sql`'Sale ' || number`, href: (id) => `/transactions/sales/${id}` },
  purchaseId: { type: "Delivery", table: sql`purchases`, label: sql`'Delivery ' || number`, href: (id) => `/transactions/purchases/${id}` },
  orderId: { type: "Purchase order", table: sql`purchase_orders`, label: sql`'PO #' || number`, href: (id) => `/suppliers/orders/${id}` },
  quotationId: { type: "Quotation", table: sql`quotations`, label: sql`'Quotation of ' || quoted_on`, href: (id) => `/suppliers/quotations/${id}` },
  expenseId: { type: "Expense", table: sql`expenses`, label: sql`description`, href: (id) => `/transactions/expense/${id}` },
  documentId: { type: "Document", table: sql`documents`, label: sql`title`, href: (id) => `/documents/${id}` },
  accountId: { type: "Account", table: sql`accounts`, label: sql`name` },
  fromAccountId: { type: "From", table: sql`accounts`, label: sql`name` },
  toAccountId: { type: "To", table: sql`accounts`, label: sql`name` },
  reminderId: { type: "Reminder", table: sql`reminders`, label: sql`title` },
};
const MAX_RECORDS = 12;

/** Every id in the request, however deep, in the order it was given. */
function idsIn(value: unknown, found = new Map<string, string>()): Map<string, string> {
  if (Array.isArray(value)) for (const item of value) idsIn(item, found);
  else if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      if (typeof item === "string" && LINKS[key]) found.set(item, key);
      else idsIn(item, found);
    }
  }
  return found;
}

async function recordsOf(ctx: TxCtx, input: unknown): Promise<PreviewRecord[]> {
  const records: PreviewRecord[] = [];
  for (const [id, key] of [...idsIn(input)].slice(0, MAX_RECORDS)) {
    const { type, table, label, href } = LINKS[key]!;
    const { rows } = await ctx.tx.execute<{ label: string }>(sql`select ${label} as label from ${table} where id = ${id}`);
    if (rows[0]) records.push({ type, label: rows[0].label, href: href?.(id) });
  }
  return records;
}

/** Thrown to leave the savepoint. Never seen outside this file. */
class Undo extends Error {}

export async function buildPreview(ctx: TxCtx, input: unknown, run: (ctx: TxCtx) => Promise<unknown>): Promise<Preview> {
  const { currency } = ctx.business;
  const records = await recordsOf(ctx, input);
  const changes: PreviewChange[] = [];
  try {
    await ctx.tx.transaction(async (tx) => {
      const trial: TxCtx = { ...ctx, tx };
      const before = await snapshot(trial);
      await run(trial);
      const after = await snapshot(trial);
      for (const kind of KINDS) {
        for (const id of new Set([...before[kind].keys(), ...after[kind].keys()])) {
          const [was, is] = [before[kind].get(id) ?? 0, after[kind].get(id) ?? 0];
          if (was === is) continue;
          const up = is > was;
          const sign = up ? "+" : "−";
          if (kind === "total") {
            changes.push({ label: TOTALS[id]!, kind: "money", change: `${sign}${money(Math.abs(is - was), currency).display}`, up });
            continue;
          }
          const table = { account: sql`accounts`, customer: sql`customers`, supplier: sql`suppliers`, product: sql`products` }[kind];
          const { rows } = await tx.execute<{ name: string; unit?: string }>(sql`select name${kind === "product" ? sql`, unit` : sql``} from ${table} where id = ${id}`);
          const show = (value: number) => (kind === "product" ? `${formatQuantity(value)} ${rows[0]!.unit}` : money(value, currency).display);
          changes.push({
            label: LABELS[kind](rows[0]!.name),
            kind: kind === "product" ? "stock" : "money",
            before: show(was), after: show(is), change: `${sign}${show(Math.abs(is - was))}`, up,
            // Something this very change creates has no page yet.
            href: before[kind].has(id) ? { account: `/finance/accounts/${id}`, customer: `/customers/${id}`, supplier: `/suppliers/${id}`, product: `/inventory/${id}` }[kind] : undefined,
            ...((kind === "account" || kind === "supplier") && { managers: true as const }),
          });
        }
      }
      throw new Undo();
    });
  } catch (error) {
    if (!(error instanceof Undo)) throw error;
  }
  return { records, changes };
}
