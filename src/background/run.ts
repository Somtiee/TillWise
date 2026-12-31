/** Runs the scheduled checks for one business, or for every business. Each check stands alone: one that fails stops no other. */
import type { Ctx } from "@/core/context";
import { AppError } from "@/core/errors";
import { log } from "@/core/log";
import { backgroundOn, businessesToCheck, claimTask, settleTask, TASK_NAMES, type TaskName, taskSpec } from "@/modules/background";
import { businessesOf } from "@/modules/business";
import { periodOf, WORK } from "./work";

const LIMIT_MS = 90_000;
const inTime = <T>(work: Promise<T>) => {
  let timer: NodeJS.Timeout;
  const limit = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new AppError("unavailable", "It took too long")), LIMIT_MS); });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
};

export interface Ran { task: TaskName; status: "done" | "failed" | "skipped"; error?: string }

/** `ctx` says whose business. The work runs as "system", with the owner's sight and no power over the records. */
export async function runChecks(ctx: Ctx, startedBy: "schedule" | "person", names: readonly TaskName[] = TASK_NAMES): Promise<Ran[]> {
  const system: Ctx = { ...ctx, via: "system", conversationId: undefined };
  const ran: Ran[] = [];
  for (const task of names) {
    const period = periodOf(system, Boolean(taskSpec(task).monthly));
    const held = await claimTask(system, task, period, startedBy);
    if (!held) {
      ran.push({ task, status: "skipped" });
      continue;
    }
    const started = Date.now();
    try {
      // The key holds the attempt, so that a try that was cut off half-way is not taken for a finished one.
      const result = await inTime(WORK[task](system, period, `background:${task}:${period}:${held.attempts}`));
      await settleTask(system, held, { result });
      ran.push({ task, status: "done" });
      log("info", "background", { task, business: ctx.business.id, period, status: "done", attempt: held.attempts, ms: Date.now() - started });
    } catch (error) {
      const reason = error instanceof AppError ? error.message : "It failed in a way TILLWISE did not expect";
      await settleTask(system, held, { error: reason });
      ran.push({ task, status: "failed", error: reason });
      log("error", "background", { task, business: ctx.business.id, period, status: "failed", attempt: held.attempts, ms: Date.now() - started, error });
    }
  }
  return ran;
}

/** For the Sprite's automation. */
export async function runEveryBusiness(list = businessesToCheck): Promise<{ businesses: number; done: number; failed: number; skipped: number }> {
  const totals = { businesses: 0, done: 0, failed: 0, skipped: 0 };
  for (const { businessId, ownerId } of await list()) {
    // Read again as the owner, so that what the checks may see is decided where it always is.
    const place = (await businessesOf(ownerId)).find(({ business }) => business.id === businessId);
    if (!place || place.role !== "owner" || !backgroundOn(place.business)) continue;
    totals.businesses += 1;
    try {
      for (const { status } of await runChecks({ ...place, userId: ownerId, via: "system" }, "schedule")) totals[status] += 1;
    } catch (error) {
      totals.failed += 1;
      log("error", "background", { business: businessId, status: "failed", error });
    }
  }
  return totals;
}
