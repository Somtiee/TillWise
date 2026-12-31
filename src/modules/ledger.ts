/**
 * The transaction ledger: every record with a value attached, whatever kind it is, in one searchable list.
 *
 * A sale and the money received for it are separate entries, because they are separate events: one can happen without
 * the other. `flow` says what an entry did to the business's cash, so nothing unpaid is ever shown as money received.
 */
import { and, eq, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import { accounts, accountTransfers, customers, expenseCategories, expenses, paymentAllocations, payments, purchases, saleReturns, sales, suppliers, users } from "@/db/schema";
import { dateInput, type TxCtx } from "@/core/context";
import { can } from "@/core/permissions";
import { AppError } from "@/core/errors";
import { safeInteger } from "@/core/money";
import { defineQuery } from "@/core/operations";
import { cash, contains, idInput, methodInput, pageInput, pageSizeInput, searchInput } from "./shared";

export const ENTRY_TYPES = ["sale", "payment", "return", "refund", "expense", "purchase", "supplier_payment", "transfer", "stock_loss"] as const;
export type EntryType = (typeof ENTRY_TYPES)[number];

/** What staff may see. Costs, expenses and suppliers are for managers and owners. */
const STAFF_TYPES: readonly EntryType[] = ["sale", "payment", "return", "refund"];
const visibleTypes = (ctx: TxCtx) => (can(ctx, "see_finances") ? ENTRY_TYPES : STAFF_TYPES);

const none = sql`null::uuid`;
const noMethods = sql`'{}'::text[]`;

/** Each part selects the same columns in the same order. Row-level security keeps every one of them to this business. */
const PARTS: Record<EntryType, SQL> = {
  sale: sql`
    select 'sale', s.id, 'Sale ' || s.number, s.occurred_on, s.created_at, coalesce(c.name, 'Walk-in'), c.id,
      (select string_agg(i.product_name, ', ' order by i.position, i.product_name) from sale_items i where i.business_id = s.business_id and i.sale_id = s.id),
      s.reference, s.total_minor, 'none',
      (select coalesce(array_agg(distinct p.method::text), '{}') from payments p where p.business_id = s.business_id and p.sale_id = s.id and p.direction = 'in'),
      ${none}, ${none}, case when s.status = 'voided' then 'voided' when b.outstanding_minor > 0 then 'owing' else 'recorded' end, b.outstanding_minor
    from sales s join sale_balances b on b.business_id = s.business_id and b.sale_id = s.id
      left join customers c on c.business_id = s.business_id and c.id = s.customer_id`,
  payment: sql`
    select 'payment', p.id, coalesce('Payment for sale ' || s.number, 'Payment towards balance'), p.occurred_on, p.created_at, coalesce(c.name, 'Walk-in'), c.id,
      p.note, p.reference, p.amount_minor, 'in', array[p.method::text], p.account_id, ${none}, case p.status when 'voided' then 'voided' else 'recorded' end, 0
    from payments p left join sales s on s.business_id = p.business_id and s.id = p.sale_id
      left join customers c on c.business_id = p.business_id and c.id = p.customer_id
    where p.direction = 'in'`,
  return: sql`
    select 'return', r.id, 'Return ' || r.number || ' from sale ' || s.number, r.occurred_on, r.created_at, coalesce(c.name, 'Walk-in'), c.id,
      r.reason, null, r.total_minor, 'none', ${noMethods}, ${none}, ${none}, case r.status when 'voided' then 'voided' else 'recorded' end, 0
    from sale_returns r join sales s on s.business_id = r.business_id and s.id = r.sale_id
      left join customers c on c.business_id = r.business_id and c.id = r.customer_id`,
  refund: sql`
    select 'refund', p.id, 'Refund for return ' || r.number, p.occurred_on, p.created_at, coalesce(c.name, 'Walk-in'), c.id,
      r.reason, p.reference, p.amount_minor, 'out', array[p.method::text], p.account_id, ${none}, case p.status when 'voided' then 'voided' else 'recorded' end, 0
    from payments p join sale_returns r on r.business_id = p.business_id and r.id = p.return_id
      left join customers c on c.business_id = p.business_id and c.id = p.customer_id`,
  expense: sql`
    select 'expense', e.id, e.description, e.occurred_on, e.created_at, u.name, u.id, k.name, e.document_ref, e.amount_minor, 'out',
      array[e.method::text], e.account_id, ${none}, case e.status when 'voided' then 'voided' else 'recorded' end, 0
    from expenses e join expense_categories k on k.business_id = e.business_id and k.slug = e.category
      left join suppliers u on u.business_id = e.business_id and u.id = e.supplier_id`,
  purchase: sql`
    select 'purchase', d.id, 'Delivery ' || d.number, coalesce(d.received_on, d.ordered_on), d.created_at, u.name, u.id, d.note, d.reference, d.total_minor, 'none',
      (select coalesce(array_agg(distinct p.method::text), '{}') from payments p where p.business_id = d.business_id and p.purchase_id = d.id),
      ${none}, ${none}, case when d.status = 'voided' then 'voided' when b.outstanding_minor > 0 then 'owing' else 'recorded' end, b.outstanding_minor
    from purchases d join purchase_balances b on b.business_id = d.business_id and b.purchase_id = d.id
      left join suppliers u on u.business_id = d.business_id and u.id = d.supplier_id`,
  supplier_payment: sql`
    select 'supplier_payment', p.id, coalesce('Payment for delivery ' || d.number, 'Payment to supplier'), p.occurred_on, p.created_at, u.name, u.id, p.note, p.reference, p.amount_minor, 'out',
      array[p.method::text], p.account_id, ${none}, case p.status when 'voided' then 'voided' else 'recorded' end, 0
    from payments p left join purchases d on d.business_id = p.business_id and d.id = p.purchase_id
      left join suppliers u on u.business_id = p.business_id and u.id = p.supplier_id
    where p.direction = 'out' and p.return_id is null`,
  transfer: sql`
    select 'transfer', t.id, a.name || ' to ' || z.name, t.occurred_on, t.created_at, null, ${none}, t.note, null, t.amount_minor, 'none', ${noMethods}, t.from_account_id, t.to_account_id,
      case t.status when 'voided' then 'voided' else 'recorded' end, 0
    from account_transfers t join accounts a on a.business_id = t.business_id and a.id = t.from_account_id
      join accounts z on z.business_id = t.business_id and z.id = t.to_account_id`,
  stock_loss: sql`
    select 'stock_loss', m.id, p.name || ' written off', m.occurred_on, m.created_at, null, ${none}, m.reason, null, round(-m.delta_milli::numeric * m.unit_cost_minor / 1000), 'none', ${noMethods}, ${none}, ${none},
      case when exists (select 1 from stock_movements r where r.business_id = m.business_id and r.reverses_id = m.id) then 'voided' else 'recorded' end, 0
    from stock_movements m join products p on p.business_id = m.business_id and p.id = m.product_id
    where m.kind = 'damage'`,
};

const SORTS = {
  newest: sql`date desc, created_at desc, id`,
  oldest: sql`date, created_at, id`,
  largest: sql`amount desc, date desc, id`,
  smallest: sql`amount, date desc, id`,
} satisfies Record<string, SQL>;

export const ledgerFilters = z.object({
  search: searchInput.optional().describe("Part of a name, description, number or reference"),
  types: z.array(z.enum(ENTRY_TYPES)).max(ENTRY_TYPES.length).optional().describe("Leave out for every kind"),
  status: z.enum(["recorded", "owing", "voided"]).optional().describe("owing: sales and deliveries not fully paid"),
  method: methodInput.optional(),
  accountId: idInput.optional().describe("Only money that moved through this account"),
  customerId: idInput.optional().describe("Only records of this customer"),
  supplierId: idInput.optional().describe("Only records of this supplier"),
  from: dateInput.optional(),
  to: dateInput.optional(),
  sort: z.enum(["newest", "oldest", "largest", "smallest"]).default("newest"),
});

export const listTransactions = defineQuery({
  name: "list_transactions",
  description:
    "Search every kind of record in one list: sales, payments, returns, refunds, expenses, deliveries, supplier payments, transfers and stock written off. A sale and its payment are separate entries. For totals use business_summary; never add these up.",
  input: ledgerFilters.extend({ page: pageInput, pageSize: pageSizeInput }),
  minRole: "staff",
  async run(ctx, input) {
    const types = visibleTypes(ctx).filter((type) => !input.types?.length || input.types.includes(type));
    if (!types.length) return { rows: [], total: 0, page: input.page, pageSize: input.pageSize };
    const filters = [
      input.search && sql`concat_ws(' ', title, party, detail, reference) ilike ${contains(input.search)}`,
      input.status && sql`status = ${input.status}`,
      input.method && sql`${input.method} = any (methods)`,
      input.accountId && sql`${input.accountId}::uuid in (account_id, to_account_id)`,
      input.customerId && sql`type in ('sale', 'payment', 'return', 'refund') and party_id = ${input.customerId}::uuid`,
      input.supplierId && sql`type in ('purchase', 'supplier_payment', 'expense') and party_id = ${input.supplierId}::uuid`,
      input.from && sql`date >= ${input.from}::date`,
      input.to && sql`date <= ${input.to}::date`,
    ].filter((filter) => filter !== undefined && filter !== "");
    const where = filters.length ? sql`where ${sql.join(filters as SQL[], sql` and `)}` : sql``;
    const ledger = sql`ledger (type, id, title, date, created_at, party, party_id, detail, reference, amount, flow, methods, account_id, to_account_id, status, owed) as (
      ${sql.join(types.map((type) => PARTS[type]), sql` union all `)})`;
    const { rows } = await ctx.tx.execute<Record<string, string | null> & { methods: string[]; total: string }>(sql`
      with ${ledger}, found as (select * from ledger ${where}), counted as (select count(*) as total from found)
      select counted.total, page.*, page.date::text as day, a.name as account, z.name as to_account
      from counted left join lateral (select * from found order by ${SORTS[input.sort]} limit ${input.pageSize} offset ${(input.page - 1) * input.pageSize}) page on true
        left join accounts a on a.id = page.account_id left join accounts z on z.id = page.to_account_id
      order by ${SORTS[input.sort]}`);
    return {
      rows: rows
        .filter((row) => row.id)
        .map((row) => ({
          type: row.type as EntryType,
          id: row.id!,
          title: row.title!,
          date: row.day!,
          recordedAt: new Date(row.created_at!).toISOString(),
          party: row.party,
          detail: row.detail,
          reference: row.reference,
          amount: cash(ctx, safeInteger(row.amount!)),
          // A transfer has no effect on the business as a whole, but it does on one account's statement.
          flow: input.accountId && row.type === "transfer" ? (row.to_account_id === input.accountId ? "in" : "out") : (row.flow as "in" | "out" | "none"),
          methods: row.methods,
          account: row.to_account ? `${row.account} to ${row.to_account}` : row.account,
          status: row.status as "recorded" | "owing" | "voided",
          owed: cash(ctx, safeInteger(row.owed!)),
        })),
      total: Number(rows[0]?.total ?? 0),
      page: input.page,
      pageSize: input.pageSize,
    };
  },
});

interface Fact {
  label: string;
  value: string;
  href?: string;
}

/** Imported history has no account: the money moved before the accounts here were opened. */
const accountFact = (account: { id: string; name: string } | null, linked = true) =>
  account ? { value: account.name, href: linked ? `/finance/accounts/${account.id}` : undefined } : { value: "Imported from older records" };

/** One record of the simpler kinds, as facts to show. Sales and deliveries have pages of their own. */
export const getTransaction = defineQuery({
  name: "get_transaction",
  description: "One payment, refund, return, expense, transfer or stock write-off in full.",
  input: z.object({ type: z.enum(["payment", "refund", "supplier_payment", "return", "expense", "transfer"]), id: idInput }),
  minRole: "staff",
  copilot: false,
  async run(ctx, { type, id }) {
    if (!(visibleTypes(ctx) as readonly string[]).includes(type)) throw new AppError("forbidden", "You need permission to see finances for this");
    const { tx } = ctx;
    const nobody = { email: users.email, name: users.name };
    const missing = () => new AppError("not_found", "Record not found");
    const shape = (
      row: { status: string; voidReason: string | null; occurredOn: string; createdAt: Date },
      by: { name: string | null; email: string | null } | null,
      rest: { title: string; amountMinor: number; flow: "in" | "out" | "none"; facts: (Fact | false | null | undefined | "")[]; voidCommand: string | null },
    ) => ({
      type,
      id,
      title: rest.title,
      amount: cash(ctx, rest.amountMinor),
      flow: rest.flow,
      status: row.status,
      voidReason: row.voidReason,
      date: row.occurredOn,
      recordedAt: row.createdAt,
      recordedBy: by?.name ?? by?.email ?? null,
      facts: rest.facts.filter((fact): fact is Fact => Boolean(fact)),
      voidCommand: row.status === "posted" ? rest.voidCommand : null,
    });

    if (type === "expense") {
      const [row] = await tx
        .select({ expense: expenses, category: expenseCategories.name, account: accounts, supplier: suppliers.name, by: nobody })
        .from(expenses)
        .innerJoin(expenseCategories, eq(expenseCategories.slug, expenses.category))
        .leftJoin(accounts, eq(accounts.id, expenses.accountId))
        .leftJoin(suppliers, eq(suppliers.id, expenses.supplierId))
        .leftJoin(users, eq(users.id, expenses.createdBy))
        .where(eq(expenses.id, id));
      if (!row) throw missing();
      const { expense } = row;
      return shape(expense, row.by, {
        title: expense.description,
        amountMinor: expense.amountMinor,
        flow: "out",
        voidCommand: "void_expense",
        facts: [
          { label: "Category", value: row.category },
          { label: "Paid from", ...accountFact(row.account) },
          { label: "Method", value: expense.method },
          row.supplier && { label: "Paid to", value: row.supplier },
          expense.documentRef && { label: "Receipt or bill", value: expense.documentRef },
          expense.notes && { label: "Notes", value: expense.notes },
        ],
      });
    }
    if (type === "transfer") {
      const [row] = await tx
        .select({ transfer: accountTransfers, from: accounts.name, by: nobody })
        .from(accountTransfers)
        .innerJoin(accounts, eq(accounts.id, accountTransfers.fromAccountId))
        .leftJoin(users, eq(users.id, accountTransfers.createdBy))
        .where(eq(accountTransfers.id, id));
      if (!row) throw missing();
      const { transfer } = row;
      const [to] = await tx.select({ name: accounts.name }).from(accounts).where(eq(accounts.id, transfer.toAccountId));
      return shape(transfer, row.by, {
        title: `${row.from} to ${to!.name}`,
        amountMinor: transfer.amountMinor,
        flow: "none",
        voidCommand: "void_transfer",
        facts: [
          { label: "From", value: row.from, href: `/finance/accounts/${transfer.fromAccountId}` },
          { label: "To", value: to!.name, href: `/finance/accounts/${transfer.toAccountId}` },
          transfer.note && { label: "Note", value: transfer.note },
        ],
      });
    }
    if (type === "return") {
      const [row] = await tx
        .select({ returned: saleReturns, sale: sales.number, customer: customers.name, by: nobody })
        .from(saleReturns)
        .innerJoin(sales, eq(sales.id, saleReturns.saleId))
        .leftJoin(customers, eq(customers.id, saleReturns.customerId))
        .leftJoin(users, eq(users.id, saleReturns.createdBy))
        .where(eq(saleReturns.id, id));
      if (!row) throw missing();
      const { returned } = row;
      return shape(returned, row.by, {
        title: `Return ${returned.number}`,
        amountMinor: returned.totalMinor,
        flow: "none",
        voidCommand: "void_return",
        facts: [
          { label: "Sale", value: `Sale ${row.sale}`, href: `/transactions/sales/${returned.saleId}` },
          { label: "Customer", value: row.customer ?? "Walk-in" },
          { label: "Refunded", value: cash(ctx, returned.refundMinor).display },
          { label: "Reason", value: returned.reason },
        ],
      });
    }

    const [row] = await tx
      .select({ payment: payments, account: accounts, sale: sales.number, purchase: purchases.number, customer: customers.name, supplier: suppliers.name, by: nobody })
      .from(payments)
      .leftJoin(accounts, eq(accounts.id, payments.accountId))
      .leftJoin(sales, eq(sales.id, payments.saleId))
      .leftJoin(purchases, eq(purchases.id, payments.purchaseId))
      .leftJoin(customers, eq(customers.id, payments.customerId))
      .leftJoin(suppliers, eq(suppliers.id, payments.supplierId))
      .leftJoin(users, eq(users.id, payments.createdBy))
      .where(eq(payments.id, id));
    const actual = row && (row.payment.returnId ? "refund" : row.payment.direction === "in" ? "payment" : "supplier_payment");
    if (!row || actual !== type) throw missing();
    const { payment } = row;
    const settled = await tx
      .select({ saleId: sales.id, sale: sales.number, purchaseId: purchases.id, purchase: purchases.number, amount: paymentAllocations.amountMinor })
      .from(paymentAllocations)
      .leftJoin(sales, and(eq(sales.id, paymentAllocations.saleId), eq(sales.status, "posted")))
      .leftJoin(purchases, and(eq(purchases.id, paymentAllocations.purchaseId), eq(purchases.status, "received")))
      .where(eq(paymentAllocations.paymentId, id));
    const live = settled.filter((item) => item.sale !== null || item.purchase !== null);
    const left = payment.amountMinor - live.reduce((total, item) => total + item.amount, 0);
    const inward = payment.direction === "in";
    return shape(payment, row.by, {
      title: type === "refund" ? "Refund" : inward ? `Payment from ${row.customer ?? "walk-in customer"}` : `Payment to ${row.supplier ?? "supplier"}`,
      amountMinor: payment.amountMinor,
      flow: inward ? "in" : "out",
      voidCommand: type !== "refund" && (payment.customerId || payment.supplierId) ? "void_payment" : null,
      facts: [
        { label: inward ? "Received into" : "Paid from", ...accountFact(row.account, can(ctx, "see_finances")) },
        { label: "Method", value: payment.method },
        payment.reference && { label: "Reference", value: payment.reference },
        payment.note && { label: "Note", value: payment.note },
        payment.returnId ? { label: "For", value: "Goods returned", href: `/transactions/return/${payment.returnId}` } : null,
        ...(payment.status === "posted" ? live : []).map((item) =>
          item.sale !== null
            ? { label: `Settled sale ${item.sale}`, value: cash(ctx, item.amount).display, href: `/transactions/sales/${item.saleId}` }
            : { label: `Settled delivery ${item.purchase}`, value: cash(ctx, item.amount).display, href: `/transactions/purchases/${item.purchaseId}` },
        ),
        payment.status === "posted" && !payment.returnId && left > 0 && { label: inward ? "Kept as credit" : "Paid in advance", value: cash(ctx, left).display },
      ],
    });
  },
});
