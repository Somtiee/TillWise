/** What the scheduled work found, and the owner's switch for it. The work itself is in src/background. */
import { and, desc, eq, inArray, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import { businesses, taskRuns } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import type { Business, Ctx } from "@/core/context";
import { defineCommand, defineQuery } from "@/core/operations";
import { type Ability, can } from "@/core/permissions";
import { limitInput } from "./shared";

interface TaskSpec { label: string; about: string; monthly?: true; /** Who may see what it found. */ needs?: Ability }

export const TASKS = {
  daily_summary: { label: "Daily summary", about: "Yesterday's sales, and what needs you today.", needs: "see_finances" },
  low_stock: { label: "Low stock", about: "Products at or under the level you set." },
  overdue_customers: { label: "Overdue customer balances", about: "Customers past the time they had to pay.", needs: "see_finances" },
  supplier_bills: { label: "Supplier bills due", about: "Bills that are late, or due within seven days.", needs: "manage_suppliers" },
  documents: { label: "Documents", about: "Reads any file that was left unread, and counts what waits for you.", needs: "manage_suppliers" },
  monthly_report: { label: "Monthly report", about: "Makes last month's business summary and puts it in your documents.", monthly: true, needs: "see_finances" },
} as const satisfies Record<string, TaskSpec>;
export type TaskName = keyof typeof TASKS;
export const TASK_NAMES = Object.keys(TASKS) as TaskName[];
export const taskSpec = (name: TaskName): TaskSpec => TASKS[name];

/** What a piece of work found, in words and links. Never a whole record. */
export interface Finding { headline: string; count: number; href: string; lines?: string[] }

export const backgroundOn = ({ preferences }: Pick<Business, "preferences">) => preferences.background !== "off";

const scopeOf = (ctx: Ctx) => ({ businessId: ctx.business.id, userId: ctx.userId });
const MOST_TRIES = 5;

/**
 * Takes a piece of work for a period. Null means that it is done, or that someone else is at it. Not a command, like the
 * notes on connections: it is not part of the business's records, and would bury their history.
 */
export async function claimTask(ctx: Ctx, task: TaskName, period: string, startedBy: "schedule" | "person"): Promise<{ id: string; attempts: number } | null> {
  // A person may ask for a fresh look at any time. A report that is made is made: another one is asked for on the reports page.
  const again = startedBy === "person" && !taskSpec(task).monthly ? eq(taskRuns.status, "done") : undefined;
  return withTenant(scopeOf(ctx), async (tx) => {
    const [taken] = await tx.insert(taskRuns).values({ businessId: ctx.business.id, task, period, startedBy })
      .onConflictDoUpdate({
        target: [taskRuns.businessId, taskRuns.task, taskRuns.period],
        set: { status: "running", attempts: sql`${taskRuns.attempts} + 1`, startedBy, startedAt: sql`now()`, finishedAt: null, error: null },
        setWhere: or(
          and(eq(taskRuns.status, "failed"), startedBy === "person" ? undefined : lt(taskRuns.attempts, MOST_TRIES)),
          // Whoever had it never came back: the server stopped, or the work was cut off.
          and(eq(taskRuns.status, "running"), lt(taskRuns.startedAt, sql`now() - interval '10 minutes'`)),
          again,
        ),
      })
      .returning({ id: taskRuns.id, attempts: taskRuns.attempts });
    return taken ?? null;
  });
}

/** Writes how it went, but only for whoever holds the work now. */
export const settleTask = (ctx: Ctx, held: { id: string; attempts: number }, outcome: { result: Finding } | { error: string }) =>
  withTenant(scopeOf(ctx), (tx) =>
    tx.update(taskRuns)
      .set("result" in outcome ? { status: "done", result: outcome.result, finishedAt: new Date() } : { status: "failed", error: outcome.error.slice(0, 300), finishedAt: new Date() })
      .where(and(eq(taskRuns.id, held.id), eq(taskRuns.attempts, held.attempts), eq(taskRuns.status, "running"))));

export const backgroundWork = defineQuery({
  name: "background_work",
  description: "What TILLWISE's scheduled checks last found for this business, and when each one ran.",
  input: z.object({ limit: limitInput }),
  minRole: "staff",
  copilot: false,
  async run(ctx, { limit }) {
    const mine = TASK_NAMES.filter((name) => { const { needs } = taskSpec(name); return !needs || can(ctx, needs); });
    const rows = await ctx.tx.select().from(taskRuns).where(inArray(taskRuns.task, mine)).orderBy(desc(taskRuns.startedAt)).limit(limit);
    const stuck = Date.now() - 10 * 60_000;
    return {
      on: backgroundOn(ctx.business),
      tasks: mine.map((name) => ({ name, label: taskSpec(name).label, about: taskSpec(name).about, monthly: Boolean(taskSpec(name).monthly) })),
      runs: rows.map((row) => ({
        id: row.id, task: row.task as TaskName, period: row.period, attempts: row.attempts, startedBy: row.startedBy, startedAt: row.startedAt, finishedAt: row.finishedAt,
        status: row.status === "running" && row.startedAt.getTime() < stuck ? ("failed" as const) : row.status,
        error: row.status === "running" && row.startedAt.getTime() < stuck ? "It was cut off. The next round picks it up" : row.error,
        result: row.result as Finding | null,
      })),
    };
  },
});

export const setBackgroundWork = defineCommand({
  name: "set_background_work",
  description: "Switch the scheduled checks on or off for this business.",
  input: z.object({ on: z.boolean() }),
  minRole: "owner",
  copilot: false,
  financial: false,
  async prepare(_ctx, input) {
    return { input, summary: input.on ? "Switch scheduled checks on" : "Switch scheduled checks off", sensitive: null };
  },
  async run(ctx, { on }) {
    await ctx.tx.update(businesses).set({ preferences: sql`${businesses.preferences} || ${JSON.stringify({ background: on ? "on" : "off" })}::jsonb` }).where(eq(businesses.id, ctx.business.id));
    return { result: { on }, audit: { action: on ? "business.background_on" : "business.background_off", entityType: "business", entityId: ctx.business.id, details: {} } };
  },
});

/** Every business that wants its checks, with its owner. For the scheduler, which starts with nobody signed in. */
export async function businessesToCheck(): Promise<{ businessId: string; ownerId: string }[]> {
  return withTenant({ businessId: null, userId: null }, async (tx) => {
    const { rows } = await tx.execute<{ business_id: string; owner_id: string }>(sql`select * from app_background_businesses()`);
    return rows.map((row) => ({ businessId: row.business_id, ownerId: row.owner_id }));
  });
}
