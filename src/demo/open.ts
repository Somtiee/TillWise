/** Opening a demo shop, and starting again with a fresh one. */
import { randomUUID } from "node:crypto";
import type { Business, Ctx } from "@/core/context";
import { AppError } from "@/core/errors";
import { submitCommand } from "@/core/operations";
import { businessesOf } from "@/modules/business";
import { createDemo } from "@/modules/demo";
import { leaveDemo } from "@/modules/team";
import { furnishDemo } from "./furnish";

const FRESH_A_DAY = 5;
const making = new Map<string, Promise<Business>>();
const made = new Map<string, { day: string; count: number }>();

/**
 * This person's own demo shop, made the first time. A second press while it is being made gets the same one. `fresh` makes
 * a new one and then takes the old one off their list; it never looks at a business that is not a demo.
 */
export function openDemoShop(userId: string, fresh = false): Promise<Business> {
  const running = making.get(userId);
  if (running) return running;
  const work = open(userId, fresh).finally(() => making.delete(userId));
  making.set(userId, work);
  return work;
}

async function open(userId: string, fresh: boolean): Promise<Business> {
  const earlier = (await businessesOf(userId)).filter(({ business, role }) => business.isDemo && role === "owner");
  if (earlier[0] && !fresh) return earlier[0].business;
  // Each one is ten weeks of records and a few files. Counted in memory: a restart forgives, which does no harm.
  const day = new Date().toISOString().slice(0, 10);
  const today = made.get(userId)?.day === day ? made.get(userId)!.count : 0;
  if (today >= FRESH_A_DAY) throw new AppError("conflict", "You have made five demo shops today. Try again tomorrow");
  made.set(userId, { day, count: today + 1 });

  const business = await createDemo(userId);
  await furnishDemo({ business, userId, role: "owner", via: "user" });
  for (const place of earlier) {
    const old: Ctx = { ...place, userId, via: "user" };
    await submitCommand(old, leaveDemo, {}, randomUUID());
  }
  return business;
}
