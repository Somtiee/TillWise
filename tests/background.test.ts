import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { documents, taskRuns } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import { runChecks, runEveryBusiness } from "@/background/run";
import { periodOf, WORK } from "@/background/work";
import { type Ctx, today } from "@/core/context";
import { uploadDocument } from "@/documents/upload";
import { businessesToCheck, claimTask, settleTask, TASK_NAMES } from "@/modules/background";
import { addMember, everything, execute, newBusiness, newProduct, query, submit } from "./helpers";

beforeAll(() => {
  vi.stubEnv("STORAGE_PROVIDER", "local");
  vi.stubEnv("STORAGE_DIR", mkdtempSync(join(tmpdir(), "tillwise-background-")));
});
const scope = (ctx: Ctx) => ({ businessId: ctx.business.id, userId: ctx.userId });
const runsOf = async (ctx: Ctx) => (await query(ctx, "background_work", { limit: 50 })) as { on: boolean; runs: { task: string; status: string; attempts: number; error: string | null; result: { headline: string; count: number; href: string; lines?: string[] } }[] };
const found = async (ctx: Ctx, task: string) => (await runsOf(ctx)).runs.find((run) => run.task === task)!;
const daysFromNow = (ctx: Ctx, days: number) => today(ctx.business.timezone, new Date(Date.now() + days * 86_400_000));

describe("scheduled checks", () => {
  it("find what the records say, for one business only", async () => {
    const [shop, other] = [await newBusiness(), await newBusiness("Other")];
    const rice = await newProduct(shop, { openingStock: "3", reorderLevel: "5" });
    const buyer = await execute(shop, "create_customer", { name: "Bright Canteen" });
    await execute(shop, "update_customer", { customerId: buyer.customerId, termsDays: 7 });
    await execute(shop, "record_sale", { items: [{ productId: rice, quantity: "1" }], customerId: buyer.customerId, occurredOn: daysFromNow(shop, -30) });
    const { supplierId } = await execute(shop, "create_supplier", { name: "Northgate Grains" });
    for (const [reference, days] of [["A", 5], ["B", 30], ["C", -2]] as const) await execute(shop, "receive_stock", { supplierId, reference, dueOn: daysFromNow(shop, days), occurredOn: daysFromNow(shop, -10), items: [{ productId: rice, quantity: "0.1", unitCost: "1000" }] });

    expect((await runChecks(shop, "schedule")).map(({ status }) => status)).toEqual(TASK_NAMES.map(() => "done"));
    await runChecks(other, "schedule");
    expect((await found(shop, "low_stock")).result).toMatchObject({ count: 1, lines: ["Rice: 2.3 bag left, reorder at 5"] });
    expect((await found(shop, "overdue_customers")).result).toMatchObject({ count: 1, headline: "1 customer is past due, ₦1,500.00 altogether.", lines: ["Bright Canteen: 23 days late"] });
    // The one due in a month is not mentioned.
    expect((await found(shop, "supplier_bills")).result).toMatchObject({ count: 2, lines: ["Northgate Grains: 2 days late", "Northgate Grains: due in 5 days"] });
    for (const task of ["low_stock", "overdue_customers", "supplier_bills"]) expect((await found(other, task)).result.count).toBe(0);
  });

  it("are done once for a day, however often the scheduler comes round", async () => {
    const shop = await newBusiness();
    await Promise.all([runChecks(shop, "schedule"), runChecks(shop, "schedule")]);
    expect((await runChecks(shop, "schedule")).every(({ status }) => status === "skipped")).toBe(true);
    const { runs } = await runsOf(shop);
    expect(runs).toHaveLength(TASK_NAMES.length);
    expect(runs.every(({ attempts, status }) => attempts === 1 && status === "done")).toBe(true);
    // A person may ask again.
    expect((await runChecks(shop, "person", ["low_stock"]))[0]!.status).toBe("done");
    expect((await found(shop, "low_stock")).attempts).toBe(2);
  });

  it("carry on when one fails, say so, and try that one again next time", async () => {
    const shop = await newBusiness();
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = vi.spyOn(WORK, "low_stock").mockRejectedValueOnce(new Error("secret detail"));
    const first = await runChecks(shop, "schedule");
    expect(first.filter(({ status }) => status === "failed").map(({ task }) => task)).toEqual(["low_stock"]);
    expect(await found(shop, "low_stock")).toMatchObject({ status: "failed", error: "It failed in a way TILLWISE did not expect" });
    const second = await runChecks(shop, "schedule");
    expect(second.filter(({ status }) => status === "done").map(({ task }) => task)).toEqual(["low_stock"]);
    broken.mockRestore();
    quiet.mockRestore();
  });

  it("pick up work that was cut off, and ignore whoever finishes too late", async () => {
    const shop = await newBusiness();
    const day = today(shop.business.timezone);
    const held = (await claimTask(shop, "low_stock", day, "schedule"))!;
    expect(await claimTask(shop, "low_stock", day, "person")).toBeNull();
    await withTenant(scope(shop), (tx) => tx.update(taskRuns).set({ startedAt: new Date(Date.now() - 11 * 60_000) }).where(eq(taskRuns.id, held.id)));
    expect((await found(shop, "low_stock")).status).toBe("failed");
    const next = (await claimTask(shop, "low_stock", day, "schedule"))!;
    await settleTask(shop, held, { error: "late" });
    await settleTask(shop, next, { result: { headline: "ok", count: 0, href: "/" } });
    expect(await found(shop, "low_stock")).toMatchObject({ status: "done", attempts: 2, error: null });
  });

  it("read a document whose reading was lost", async () => {
    const shop = await newBusiness();
    const stored = await uploadDocument(shop, { fileName: "note.txt", claimedType: "text/plain", bytes: Buffer.from("Delivery fee agreed at 5000"), key: randomUUID() });
    if (stored.status !== "stored") throw new Error("not stored");
    await withTenant(scope(shop), (tx) => tx.update(documents).set({ updatedAt: new Date(Date.now() - 3_600_000) }).where(eq(documents.id, stored.documentId)));
    await runChecks(shop, "schedule", ["documents"]);
    expect((await query(shop, "get_document", { documentId: stored.documentId })).status).not.toBe("queued");
    expect((await found(shop, "documents")).result.headline).toContain("1 left unread before was read now");
  });

  it("make last month's report once, and only when there is something to report", async () => {
    const [shop, empty] = [await newBusiness(), await newBusiness()];
    const from = periodOf(shop, true);
    await execute(shop, "record_expense", { category: "transport", description: "Bus", amount: "500", method: "cash", occurredOn: from });
    for (const ctx of [shop, shop, empty]) await runChecks(ctx, "schedule", ["monthly_report"]);
    const reports = await query(shop, "list_reports", {});
    expect(reports.rows ?? reports).toHaveLength(1);
    expect((await query(shop, "list_documents", { origin: "generated" })).total).toBe(1);
    expect((await found(empty, "monthly_report")).result.headline).toContain("no report was made");
    expect(periodOf(shop, true, new Date("2027-01-01T08:00:00Z"))).toBe("2026-12-01");
  });

  it("show each member only what they may see", async () => {
    const shop = await newBusiness();
    await runChecks(shop, "schedule");
    expect(new Set((await runsOf(await addMember(shop, "staff"))).runs.map(({ task }) => task))).toEqual(new Set(["low_stock"]));
    expect((await runsOf(await addMember(shop, "manager"))).runs).toHaveLength(TASK_NAMES.length);
  });

  it("can never change the records, whatever they try", async () => {
    const shop = await newBusiness();
    const productId = await newProduct(shop);
    const system: Ctx = { ...shop, via: "system" };
    for (const [name, input] of [
      ["record_expense", { category: "transport", description: "Bus fare", amount: "5", method: "cash" }],
      ["record_sale", { items: [{ productId, quantity: "1" }], payment: { method: "cash" } }],
      ["create_customer", { name: "Someone" }],
      ["adjust_stock", { productId, countedQuantity: "1", reason: "Counted" }],
    ] as const) await expect(submit(system, name, input), name).rejects.toThrow("Scheduled work can't change");
    expect((await query(shop, "list_transactions", everything)).total).toBe(0);
    expect(await query(shop, "list_approvals")).toEqual([]);
  });

  it("skip a business whose owner switched them off", async () => {
    const [on, off] = [await newBusiness(), await newBusiness()];
    await execute(off, "set_background_work", { on: false });
    await expect(submit(await addMember(on, "manager"), "set_background_work", { on: false })).rejects.toThrow("owner");
    const quiet = vi.spyOn(console, "info").mockImplementation(() => {});
    // The other test files use the same database at this moment, so only these two are run.
    const listed = (await businessesToCheck()).filter(({ businessId }) => [on.business.id, off.business.id].includes(businessId));
    expect(listed).toEqual([{ businessId: on.business.id, ownerId: on.userId }]);
    const totals = await runEveryBusiness(async () => [...listed, { businessId: off.business.id, ownerId: off.userId }]);
    quiet.mockRestore();
    expect(totals).toMatchObject({ businesses: 1, failed: 0 });
    expect((await runsOf(on)).runs).toHaveLength(TASK_NAMES.length);
    expect((await runsOf(off)).runs).toEqual([]);
  }, 120_000);
});
