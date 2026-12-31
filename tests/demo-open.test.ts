import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Ctx } from "@/core/context";
import { openDemoShop } from "@/demo/open";
import { businessesOf } from "@/modules/business";
import { execute, newBusiness, query, submit } from "./helpers";

describe("opening the demo", () => {
  beforeAll(() => {
    vi.stubEnv("STORAGE_PROVIDER", "local");
    vi.stubEnv("STORAGE_DIR", mkdtempSync(join(tmpdir(), "tillwise-demo-")));
  });
  afterAll(() => {
    vi.unstubAllEnvs();
  });

  it("gives sample papers, a report and conversations, and a fresh shop on request without touching a real one", { timeout: 60_000 }, async () => {
    const mine = await newBusiness("Mine");
    await execute(mine, "create_customer", { name: "Real person" });
    const [first, twice] = await Promise.all([openDemoShop(mine.userId), openDemoShop(mine.userId)]);
    expect(twice.id).toBe(first.id);
    const at = (business: typeof first): Ctx => ({ business, userId: mine.userId, role: "owner", via: "user" });

    const { rows } = await query(at(first), "list_documents", {});
    expect(rows.map((row: any) => row.status).filter((status: string) => status === "awaiting_review").length).toBeGreaterThanOrEqual(2);
    expect(rows).toHaveLength(4);
    expect(await query(at(first), "list_approvals")).toHaveLength(3);
    expect((await query(at(first), "list_conversations", {})).length).toBe(2);
    expect((await query(at(first), "background_work", {})).runs.every((run: any) => run.status === "done")).toBe(true);
    const orders = await query(at(first), "list_purchase_orders", {});
    expect(orders.map((order: any) => order.status).sort()).toEqual(["draft", "partial"]);

    const second = await openDemoShop(mine.userId, true);
    expect(second.id).not.toBe(first.id);
    expect((await businessesOf(mine.userId)).map(({ business }) => business.id)).toEqual([mine.business.id, second.id]);
    expect((await query(mine, "list_customers", {})).length).toBe(1);
    await expect(submit(mine, "leave_demo", {})).rejects.toThrow("Only a demo shop");
  });
});
