/**
 * What each scheduled check does. All of them read through the same queries a person's screen uses, so a finding can't
 * disagree with the page it links to. None sends anything to anybody, and src/core/operations.ts refuses if one tries to
 * change a business record.
 */
import { and, asc, eq, isNull, isNotNull, lt, or, sql } from "drizzle-orm";
import { documents } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import { type Ctx, today } from "@/core/context";
import type { Money } from "@/core/money";
import { runQuery, settled, submitCommand } from "@/core/operations";
import { processDocument } from "@/documents/process";
import { mayIndex } from "@/documents/search-terms";
import type { Finding, TaskName } from "@/modules/background";
import { dailyBriefing } from "@/modules/briefing";
import { customerDebts } from "@/modules/customers";
import { indexWaitingDocuments, searchByMeaning } from "@/modules/document-index";
import { documentOverview } from "@/modules/documents";
import { businessSummary } from "@/modules/insights";
import { listProducts } from "@/modules/inventory";
import { generateReport } from "@/modules/reports";
import { daysBetween } from "@/modules/shared";
import { supplierPayables } from "@/modules/suppliers";
import { keepReport } from "@/reports/keep";

const some = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const late = (days: number) => (days > 0 ? `${some(days, "day")} late` : days === 0 ? "due today" : `due in ${some(-days, "day")}`);

/** The period a check is about: today, or for monthly work the first day of last month. */
export function periodOf(ctx: Ctx, monthly: boolean, now = new Date()): string {
  const day = today(ctx.business.timezone, now);
  if (!monthly) return day;
  const [year, month] = day.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 10);
}

type Debts = { rows: { customer: { id: string; name: string }; daysLate: number }[]; overdue: Money };
type Bills = { rows: { supplier: { name: string }; dueOn: string; hasDueDate: boolean }[] };

export const WORK: Record<TaskName, (ctx: Ctx, period: string, key: string) => Promise<Finding>> = {
  async daily_summary(ctx) {
    const briefing = (await runQuery(ctx, dailyBriefing, {})) as { points: string[]; sales: { salesCount: number } | null };
    return { headline: briefing.points.join(" "), count: briefing.sales?.salesCount ?? 0, href: "/" };
  },

  async low_stock(ctx) {
    const rows = (await runQuery(ctx, listProducts, { lowStockOnly: true, limit: 100 })) as { name: string; unit: string; onHand: string; reorderLevel: string }[];
    return {
      headline: rows.length ? `${some(rows.length, "product is", "products are")} at or under the reorder level.` : "Every product is above its reorder level.",
      count: rows.length, href: "/inventory?show=low", lines: rows.slice(0, 5).map((row) => `${row.name}: ${row.onHand} ${row.unit} left, reorder at ${row.reorderLevel}`),
    };
  },

  async overdue_customers(ctx) {
    const { rows, overdue } = (await runQuery(ctx, customerDebts, {})) as Debts;
    const worst = new Map<string, { name: string; days: number }>();
    for (const { customer, daysLate } of rows) if (daysLate > 0) worst.set(customer.id, { name: customer.name, days: Math.max(daysLate, worst.get(customer.id)?.days ?? 0) });
    const people = [...worst.values()].sort((a, b) => b.days - a.days);
    return {
      headline: people.length ? `${some(people.length, "customer is", "customers are")} past due, ${overdue.display} altogether.` : "No customer is past due.",
      count: people.length, href: "/customers?show=owing", lines: people.slice(0, 5).map(({ name, days }) => `${name}: ${late(days)}`),
    };
  },

  async supplier_bills(ctx) {
    const { rows } = (await runQuery(ctx, supplierPayables, {})) as Bills;
    // Without a due date there is no saying that a bill is late.
    const now = today(ctx.business.timezone);
    const soon = rows.filter((row) => row.hasDueDate).map((row) => ({ name: row.supplier.name, days: daysBetween(row.dueOn, now) })).filter(({ days }) => days >= -7).sort((a, b) => b.days - a.days);
    return {
      headline: soon.length ? `${some(soon.length, "supplier bill is", "supplier bills are")} late or due within seven days.` : "No supplier bill is due within seven days.",
      count: soon.length, href: "/suppliers/payables", lines: soon.slice(0, 5).map(({ name, days }) => `${name}: ${late(days)}`),
    };
  },

  /** Picks up what a restart cut off, then counts what only a person can do. */
  async documents(ctx) {
    const left = await withTenant({ businessId: ctx.business.id, userId: ctx.userId }, (tx) =>
      tx.select({ id: documents.id }).from(documents)
        .where(and(isNull(documents.archivedAt), isNotNull(documents.storageId), or(
          and(eq(documents.status, "queued"), isNull(documents.error), lt(documents.updatedAt, sql`now() - interval '5 minutes'`)),
          and(eq(documents.status, "processing"), lt(documents.updatedAt, sql`now() - interval '10 minutes'`)),
        ))).orderBy(asc(documents.createdAt)).limit(20));
    for (const { id } of left) await processDocument(ctx, id);
    if (mayIndex(ctx.business) && (await searchByMeaning(ctx))) await submitCommand(ctx, indexWaitingDocuments, {}, crypto.randomUUID());
    await settled();
    const { byStatus } = (await runQuery(ctx, documentOverview, {})) as { byStatus: Record<string, number> };
    const [review, failed] = [byStatus.awaiting_review ?? 0, byStatus.failed ?? 0];
    const parts = [review && `${some(review, "document waits", "documents wait")} for your check`, failed && `${failed} could not be read`, left.length && `${left.length} left unread before ${left.length === 1 ? "was" : "were"} read now`].filter(Boolean);
    return { headline: parts.length ? `${parts.join(", ")}.` : "No document is waiting.", count: review + failed, href: review ? "/documents?status=awaiting_review" : "/documents" };
  },

  async monthly_report(ctx, period, key) {
    const [year, month] = period.split("-").map(Number) as [number, number];
    const range = { from: period, to: new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10) };
    const name = new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${period}T00:00:00Z`));
    const totals = (await runQuery(ctx, businessSummary, range)) as { salesCount: number; cashIn: Money; cashOut: Money };
    if (!totals.salesCount && !totals.cashIn.minor && !totals.cashOut.minor) return { headline: `Nothing was recorded in ${name}, so no report was made.`, count: 0, href: "/reports" };
    const made = await submitCommand(ctx, generateReport, { kind: "monthly_summary", params: range }, key);
    if (made.status !== "executed") throw new Error("A scheduled report was filed for approval");
    const reportId = made.result.reportId as string;
    await keepReport(ctx, reportId, `${key}:copy`);
    await settled();
    return { headline: `Your ${name} business summary is ready, and a copy is in your documents.`, count: 1, href: `/reports/${reportId}` };
  },
};
