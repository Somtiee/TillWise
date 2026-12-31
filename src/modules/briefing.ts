/** A short briefing from yesterday's records. Figures only for those who may see them. */
import { z } from "zod";
import { today } from "@/core/context";
import { defineQuery, runQuery } from "@/core/operations";
import { can } from "@/core/permissions";
import { businessSummary, listApprovals } from "./insights";
import { customerDebts } from "./customers";
import { listProducts } from "./inventory";
import { daysBetween } from "./shared";
import { supplierPayables } from "./suppliers";

type Amount = { display: string; minor: number };
const CURRENCY_WORDS: Record<string, string> = { NGN: "naira", GHS: "cedis", KES: "shillings", USD: "dollars", EUR: "euros", GBP: "pounds", INR: "rupees", ZAR: "rand" };
const say = (display: string, currency: string) => `${display.replace(/[^\d.,]/g, "").replace(/\.\d{2}$/, "")} ${CURRENCY_WORDS[currency] ?? currency}`;

export const dailyBriefing = defineQuery({
  name: "daily_briefing",
  description: "A short briefing about yesterday's recorded sales and what needs your attention today, in the business's timezone. Available as text and as a spoken version.",
  input: z.object({}),
  minRole: "staff",
  async run(ctx) {
    const now = today(ctx.business.timezone);
    const yesterday = new Date(Date.parse(now) - 86_400_000).toISOString().slice(0, 10);
    const [summary, lowStock, debts, payables, waiting] = await Promise.all([
      can(ctx, "see_finances") ? runQuery(ctx, businessSummary, { from: yesterday, to: yesterday }) as Promise<{ revenue: Amount; salesCount: number }> : Promise.resolve(null),
      runQuery(ctx, listProducts, { lowStockOnly: true, limit: 50 }) as Promise<unknown[]>,
      can(ctx, "see_finances") ? runQuery(ctx, customerDebts, {}) as Promise<{ rows: { daysLate: number; customer: { id: string } }[]; overdue: Amount }> : Promise.resolve({ rows: [], overdue: { display: "", minor: 0 } }),
      can(ctx, "manage_suppliers") ? runQuery(ctx, supplierPayables, {}) as Promise<{ rows: { dueOn: string; hasDueDate: boolean }[] }> : Promise.resolve(null),
      (runQuery(ctx, listApprovals, { limit: 100 }) as Promise<unknown[]>).then((rows) => rows.length),
    ]);
    const greet = greeting(ctx.business.timezone);
    const day = format(now);
    const parts: string[] = [`${greet}, ${ctx.business.name}. This is your briefing for ${day}.`];
    const spoken: string[] = [`${greet}. This is your briefing for ${day}.`];
    const dueNow = new Set(debts.rows.filter((row) => row.daysLate > 0).map((row) => row.customer.id)).size;
    const billsLate = payables?.rows.filter((row) => row.hasDueDate && daysBetween(row.dueOn, now) >= -3).length ?? 0;
    const low = lowStock.length;
    if (summary) {
      const line = summary.salesCount === 0 ? "There were no recorded sales yesterday." : `Yesterday's recorded sales were ${summary.revenue.display}, across ${summary.salesCount} ${summary.salesCount === 1 ? "sale" : "sales"}.`;
      parts.push(line);
      spoken.push(summary.salesCount === 0 ? line : `Yesterday's recorded sales were ${say(summary.revenue.display, ctx.business.currency)}.`);
    }
    if (low > 0) { const s = `${low} ${low === 1 ? "product is at or below its" : "products are at or below their"} reorder level.`; parts.push(s); spoken.push(s); }
    if (dueNow > 0) { const s = `${dueNow} ${dueNow === 1 ? "customer is" : "customers are"} past due.`; parts.push(s); spoken.push(s); }
    if (billsLate > 0) { const s = `${billsLate} supplier ${billsLate === 1 ? "bill is" : "bills are"} late or due within three days.`; parts.push(s); spoken.push(s); }
    if (waiting > 0) { const s = `${waiting} ${waiting === 1 ? "request is" : "requests are"} waiting for a decision.`; parts.push(s); spoken.push(s); }
    if (parts.length === 1) { const s = "Nothing stands out. Have a good day."; parts.push(s); spoken.push(s); }
    return {
      date: now,
      range: { from: yesterday, to: yesterday },
      text: parts.join(" "),
      points: parts.slice(1),
      spoken: spoken.join(" "),
      sales: summary,
      low,
      debts: dueNow,
      bills: payables ? billsLate : null,
      waiting,
    };
  },
});

function greeting(timezone: string): string {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: timezone }).format(new Date()));
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}
const format = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
