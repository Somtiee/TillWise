/** The checks behind demo-1.test.ts and demo-2.test.ts, which share the week between them so that it takes half as long. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { today, type Ctx } from "@/core/context";
import { businessesOf } from "@/modules/business";
import { createDemo } from "@/modules/demo";
import { newBusiness, query } from "./helpers";

afterEach(() => vi.useRealTimers());

/** Trading depends on the weekday, so the shop has to work out on whichever day someone opens it. */
export const checkDays = (days: number[]) => describe("demo shop", () => {
  it.each(days)("is a business of its own whose records add up, opened %i days from now", { timeout: 30_000 }, async (later) => {
    vi.useFakeTimers({ now: Date.now() + later * 86_400_000, toFake: ["Date"] });
    const mine = await newBusiness("Mine");
    const demo = await createDemo(mine.userId);
    const owner: Ctx = { business: demo, userId: mine.userId, role: "owner", via: "user" };
    const list = await businessesOf(mine.userId);
    expect(list.map(({ business }) => [business.name, business.isDemo])).toEqual([["Mine", false], ["Oakline Stores (demo)", true]]);
    expect((await query(mine, "list_transactions")).total).toBe(0);

    const now = today(demo.timezone);
    const from = new Date(Date.parse(now) - 80 * 86_400_000).toISOString().slice(0, 10);
    const totals = await query(owner, "business_summary", { from, to: now });
    expect(totals.netProfit.minor).toBeGreaterThan(0);
    expect(totals.suppliersOwedNow.minor).toBeGreaterThan(0);
    const accounts = await query(owner, "list_accounts");
    for (const account of accounts) expect(account.balance.minor, account.name).toBeGreaterThan(0);
    const opening = accounts.reduce((sum: number, account: any) => sum + account.openingBalance.minor, 0);
    expect(totals.cashHeldNow.minor).toBe(opening + totals.netCash.minor);
    expect((await query(owner, "product_catalogue", { stock: "low" })).total).toBeGreaterThan(0);
    expect(await query(owner, "list_approvals")).toHaveLength(2);
  });
});
