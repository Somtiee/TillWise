/**
 * Matching money to what it pays for. A payment made for one sale is tied to that sale. A payment towards a balance
 * clears the oldest unpaid sales (or supplier bills) first, and anything left over waits as credit for the next one.
 */
import { and, asc, eq, gt, isNull, sql } from "drizzle-orm";
import { customers, paymentAllocations, payments, purchaseBalances, purchases, saleBalances, sales, suppliers } from "@/db/schema";
import { resolveDate, type TxCtx } from "@/core/context";
import { AppError } from "@/core/errors";
import { safeInteger } from "@/core/money";
import { sum } from "./shared";

export type Party = { customerId: string; supplierId?: undefined } | { supplierId: string; customerId?: undefined };

/** Payments and returns of the same customer or supplier take turns. Lock a sale before its customer, and both before products. */
export async function lockParty(ctx: TxCtx, party: Party) {
  const table = party.customerId ? customers : suppliers;
  const [row] = await ctx.tx.select().from(table).where(eq(table.id, party.customerId ?? party.supplierId!)).for("no key update");
  if (!row) throw new AppError("not_found", party.customerId ? "Customer not found" : "Supplier not found");
  return row;
}

export interface NewPayment {
  direction: "in" | "out";
  customerId?: string | null;
  supplierId?: string | null;
  saleId?: string;
  purchaseId?: string;
  returnId?: string;
  /** Null only with `imported`: money that moved before the accounts here were opened. */
  accountId: string | null;
  imported?: boolean;
  amountMinor: number;
  method: (typeof payments.$inferInsert)["method"];
  occurredOn: string | undefined;
  reference?: string;
  note?: string;
}

/** Records one payment. If it names a sale or a delivery, all of it settles that one. Refunds settle nothing. */
export async function insertPayment(ctx: TxCtx, payment: NewPayment): Promise<string> {
  const { saleId, purchaseId, returnId, amountMinor } = payment;
  if (amountMinor <= 0) throw new AppError("invalid", "Payment must be more than zero");
  const businessId = ctx.business.id;
  const [row] = await ctx.tx
    .insert(payments)
    .values({ businessId, ...payment, occurredOn: resolveDate(ctx, payment.occurredOn), createdBy: ctx.userId })
    .returning({ id: payments.id });
  const paymentId = row!.id;
  if (!returnId && (saleId || purchaseId)) {
    await ctx.tx.insert(paymentAllocations).values({ businessId, paymentId, saleId, purchaseId, amountMinor });
  }
  return paymentId;
}

/** Unpaid sales or bills of one party, oldest first. */
async function openDocuments(ctx: TxCtx, party: Party) {
  if (party.customerId) {
    const rows = await ctx.tx
      .select({ id: sales.id, owed: saleBalances.outstandingMinor })
      .from(sales)
      .innerJoin(saleBalances, eq(saleBalances.saleId, sales.id))
      .where(and(eq(sales.customerId, party.customerId), gt(saleBalances.outstandingMinor, 0)))
      .orderBy(asc(sales.occurredOn), asc(sales.number));
    return rows.map((row) => ({ saleId: row.id, owed: row.owed }));
  }
  const rows = await ctx.tx
    .select({ id: purchases.id, owed: purchaseBalances.outstandingMinor })
    .from(purchases)
    .innerJoin(purchaseBalances, eq(purchaseBalances.purchaseId, purchases.id))
    .where(and(eq(purchases.supplierId, party.supplierId!), gt(purchaseBalances.outstandingMinor, 0)))
    .orderBy(asc(purchases.receivedOn), asc(purchases.number));
  return rows.map((row) => ({ purchaseId: row.id, owed: row.owed }));
}

/** Uses any money not yet matched to clear what is open. Call it, with the party locked, after anything that changes either. */
export async function settle(ctx: TxCtx, party: Party): Promise<void> {
  const document = party.customerId ? paymentAllocations.saleId : paymentAllocations.purchaseId;
  // An allocation to a sale that was voided later no longer uses up the payment.
  const live = party.customerId
    ? sql`exists (select 1 from ${sales} where ${sales.id} = ${document} and ${sales.status} = 'posted')`
    : sql`exists (select 1 from ${purchases} where ${purchases.id} = ${document} and ${purchases.status} = 'received')`;
  const used = sum(sql`case when ${live} then ${paymentAllocations.amountMinor} else 0 end`);
  const free = await ctx.tx
    .select({ id: payments.id, left: sql`${payments.amountMinor} - ${used}`.mapWith(safeInteger) })
    .from(payments)
    .leftJoin(paymentAllocations, eq(paymentAllocations.paymentId, payments.id))
    .where(
      and(
        eq(payments.status, "posted"),
        party.customerId
          ? and(eq(payments.customerId, party.customerId), eq(payments.direction, "in"), isNull(payments.saleId))
          : and(eq(payments.supplierId, party.supplierId!), isNull(payments.purchaseId)),
      ),
    )
    .groupBy(payments.id)
    .having(sql`${payments.amountMinor} > ${used}`)
    .orderBy(asc(payments.occurredOn), asc(payments.createdAt));
  if (!free.length) return;

  const open = await openDocuments(ctx, party);
  const matched: (typeof paymentAllocations.$inferInsert)[] = [];
  for (const payment of free) {
    let { left } = payment;
    for (const item of open) {
      const amountMinor = Math.min(left, item.owed);
      if (amountMinor <= 0) continue;
      const { owed: _, ...target } = item;
      matched.push({ businessId: ctx.business.id, paymentId: payment.id, amountMinor, ...target });
      item.owed -= amountMinor;
      left -= amountMinor;
    }
  }
  if (matched.length) await ctx.tx.insert(paymentAllocations).values(matched);
}
