/**
 * What needs a person soon, read from the live records every time. Nothing is stored, so an item disappears by itself
 * once it is dealt with, and it never disagrees with the page it links to. TILLWISE contacts nobody.
 */
import { and, asc, eq, inArray, isNotNull, lte } from "drizzle-orm";
import { z } from "zod";
import { customerCases, customers, purchaseOrders, quotations, suppliers } from "@/db/schema";
import { today } from "@/core/context";
import { can } from "@/core/permissions";
import { defineQuery } from "@/core/operations";
import { openSales } from "./customers";
import { addDays, cash, daysBetween } from "./shared";
import { openBills } from "./suppliers";

export const ATTENTION_KINDS = ["customer_payment", "customer_case", "supplier_bill", "order_approval", "delivery", "quotation"] as const;

interface Item {
  kind: (typeof ATTENTION_KINDS)[number];
  title: string;
  note: string;
  href: string;
  /** Late already, rather than coming up. */
  late: boolean;
}

const days = (count: number) => `${count} day${count === 1 ? "" : "s"}`;
const when = (from: string, to: string) => {
  const gap = daysBetween(from, to);
  return gap === 0 ? "today" : gap === 1 ? "tomorrow" : `in ${days(gap)}`;
};

export const needsAttention = defineQuery({
  name: "needs_attention",
  description:
    "What needs someone soon: customer debts past their terms, open enquiries and complaints, supplier bills due, purchase orders waiting for approval, late or expected deliveries, and quotations about to run out. Not a full list: a supplier bill with no due date is left out for its first 30 days. For what is owed or overdue, use supplier_payables and customer_debts. Reminders people wrote are in list_reminders.",
  input: z.object({}),
  minRole: "staff",
  async run(ctx) {
    const now = today(ctx.business.timezone);
    const items: Item[] = [];

    const debts = new Map<string, { name: string; owed: number; late: number }>();
    for (const sale of await openSales(ctx)) {
      const late = daysBetween(sale.dueOn, now);
      if (late <= 0) continue;
      const debt = debts.get(sale.customer.id) ?? { name: sale.customer.name, owed: 0, late };
      debts.set(sale.customer.id, { ...debt, owed: debt.owed + sale.owedMinor, late: Math.max(debt.late, late) });
    }
    for (const [id, debt] of [...debts].sort(([, a], [, b]) => b.late - a.late)) {
      items.push({ kind: "customer_payment", title: `${debt.name} owes ${cash(ctx, debt.owed).display}`, note: `${days(debt.late)} past due`, href: `/customers/${id}`, late: true });
    }

    const cases = await ctx.tx
      .select({ kind: customerCases.kind, subject: customerCases.subject, id: customers.id, name: customers.name })
      .from(customerCases)
      .innerJoin(customers, eq(customers.id, customerCases.customerId))
      .where(eq(customerCases.status, "open"))
      .orderBy(asc(customerCases.createdAt));
    for (const entry of cases) {
      items.push({ kind: "customer_case", title: `${entry.kind === "complaint" ? "Complaint" : "Enquiry"} from ${entry.name}`, note: entry.subject, href: `/customers/${entry.id}`, late: entry.kind === "complaint" });
    }
    if (!can(ctx, "manage_suppliers")) return items;

    for (const bill of await openBills(ctx)) {
      const late = daysBetween(bill.dueOn, now);
      // Without a due date there is no saying it is late, only that it has been a month.
      if (bill.hasDueDate ? late < -7 : late < 30) continue;
      const note = !bill.hasDueDate ? `Unpaid for ${days(late)}, with no due date recorded` : late > 0 ? `${days(late)} past due` : `Due ${when(now, bill.dueOn)}`;
      items.push({ kind: "supplier_bill", title: `${bill.supplier.name} is owed ${cash(ctx, bill.owedMinor).display}`, note: `${bill.reference ? `Invoice ${bill.reference}` : `Delivery ${bill.number}`}. ${note}`, href: `/transactions/purchases/${bill.purchaseId}`, late: bill.hasDueDate && late > 0 });
    }

    const orders = await ctx.tx
      .select({ id: purchaseOrders.id, number: purchaseOrders.number, status: purchaseOrders.status, expectedOn: purchaseOrders.expectedOn, totalMinor: purchaseOrders.totalMinor, supplier: suppliers.name })
      .from(purchaseOrders)
      .innerJoin(suppliers, eq(suppliers.id, purchaseOrders.supplierId))
      .where(inArray(purchaseOrders.status, ["draft", "approved", "sent", "partial"]))
      .orderBy(asc(purchaseOrders.expectedOn), asc(purchaseOrders.number));
    for (const order of orders) {
      const href = `/suppliers/orders/${order.id}`;
      if (order.status === "draft") {
        items.push({ kind: "order_approval", title: `PO #${order.number} is waiting for approval`, note: `${order.supplier}, ${cash(ctx, order.totalMinor).display}`, href, late: false });
      } else if (order.expectedOn && order.expectedOn <= addDays(now, 3)) {
        const late = daysBetween(order.expectedOn, now);
        items.push({ kind: "delivery", title: `PO #${order.number} from ${order.supplier}`, note: late > 0 ? `Expected ${days(late)} ago and not all here` : `Expected ${when(now, order.expectedOn)}`, href, late: late > 0 });
      }
    }

    const offers = await ctx.tx
      .select({ id: quotations.id, validUntil: quotations.validUntil, supplier: suppliers.name })
      .from(quotations)
      .innerJoin(suppliers, eq(suppliers.id, quotations.supplierId))
      .where(and(eq(quotations.status, "open"), isNotNull(quotations.validUntil), lte(quotations.validUntil, addDays(now, 7))))
      .orderBy(asc(quotations.validUntil));
    for (const offer of offers) {
      const over = offer.validUntil! < now;
      items.push({ kind: "quotation", title: `Quotation from ${offer.supplier} is still open`, note: over ? `It ran out on ${offer.validUntil}` : `It runs out ${when(now, offer.validUntil!)}`, href: `/suppliers/quotations/${offer.id}`, late: over });
    }
    return items;
  },
});
