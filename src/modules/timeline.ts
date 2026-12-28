import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { auditEvents, purchaseOrders, purchases, quotations } from "@/db/schema";
import { today } from "@/core/context";
import { defineQuery } from "@/core/operations";
import type { Money } from "@/core/money";
import { listTransactions } from "./ledger";
import { cash, idInput, limitInput } from "./shared";
import { loadSupplier } from "./suppliers";

const ORDER_EVENTS: Record<string, string> = {
  "purchase_order.created": "drafted",
  "purchase_order.approved": "approved",
  "purchase_order.sent": "sent",
  "purchase_order.closed": "closed",
  "purchase_order.voided": "cancelled",
};

interface Event {
  id: string;
  date: string;
  at: number;
  title: string;
  note: string | null;
  href: string;
  amount: Money | null;
  voided: boolean;
}

export const supplierTimeline = defineQuery({
  name: "supplier_timeline",
  description: "Everything that happened with one supplier, newest first: quotations, each step of its purchase orders, deliveries, invoices and payments.",
  input: z.object({ supplierId: idInput, limit: limitInput }),
  minRole: "manager",
  async run(ctx, { supplierId, limit }) {
    await loadSupplier(ctx, supplierId);
    const { tx } = ctx;
    const { timezone } = ctx.business;
    const { rows } = (await listTransactions.run(ctx, listTransactions.input.parse({ supplierId, pageSize: limit }))) as {
      rows: { id: string; type: string; title: string; date: string; recordedAt: string; amount: Money; status: string; reference: string | null }[];
    };
    const events: Event[] = rows.map((row) => ({
      id: row.id,
      date: row.date,
      at: Date.parse(row.recordedAt),
      title: row.title,
      note: null,
      href: `/transactions/${row.type === "purchase" ? "purchases" : row.type}/${row.id}`,
      amount: row.amount,
      voided: row.status === "voided",
    }));

    const offers = await tx.select().from(quotations).where(eq(quotations.supplierId, supplierId)).orderBy(desc(quotations.createdAt)).limit(limit);
    for (const offer of offers) {
      events.push({ id: offer.id, date: offer.quotedOn, at: offer.createdAt.getTime(), title: "Quotation received", note: offer.status === "open" ? null : `Now ${offer.status}`, href: `/suppliers/quotations/${offer.id}`, amount: null, voided: false });
    }

    // The steps of an order and the arrival of an invoice live in the audit history, which nobody can rewrite.
    const steps = await tx
      .select({ id: auditEvents.id, action: auditEvents.action, at: auditEvents.createdAt, number: purchaseOrders.number, orderId: purchaseOrders.id, total: purchaseOrders.totalMinor, reason: sql<string | null>`${auditEvents.details}->>'reason'` })
      .from(auditEvents)
      .innerJoin(purchaseOrders, eq(purchaseOrders.id, auditEvents.entityId))
      .where(and(eq(purchaseOrders.supplierId, supplierId), inArray(auditEvents.action, Object.keys(ORDER_EVENTS))))
      .orderBy(desc(auditEvents.createdAt))
      .limit(limit);
    for (const step of steps) {
      events.push({ id: String(step.id), date: today(timezone, step.at), at: step.at.getTime(), title: `PO #${step.number} ${ORDER_EVENTS[step.action]}`, note: step.reason, href: `/suppliers/orders/${step.orderId}`, amount: step.action === "purchase_order.created" ? cash(ctx, step.total) : null, voided: false });
    }
    const invoices = await tx
      .select({ id: auditEvents.id, at: auditEvents.createdAt, number: purchases.number, purchaseId: purchases.id, reference: sql<string>`${auditEvents.details}->>'reference'` })
      .from(auditEvents)
      .innerJoin(purchases, eq(purchases.id, auditEvents.entityId))
      .where(and(eq(purchases.supplierId, supplierId), eq(auditEvents.action, "purchase.invoiced")))
      .orderBy(desc(auditEvents.createdAt))
      .limit(limit);
    for (const invoice of invoices) {
      events.push({ id: String(invoice.id), date: today(timezone, invoice.at), at: invoice.at.getTime(), title: `Invoice ${invoice.reference} recorded`, note: `For delivery ${invoice.number}`, href: `/transactions/purchases/${invoice.purchaseId}`, amount: null, voided: false });
    }
    return events
      .sort((a, b) => b.date.localeCompare(a.date) || b.at - a.at)
      .slice(0, limit)
      .map(({ at: _, ...event }) => event);
  },
});
