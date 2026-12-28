import pg from "pg";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "@/db/client";
import { auditEvents, customers, products, sales } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import type { Ctx } from "@/core/context";
import { businessesOf } from "@/modules/business";
import { execute, everything, newBusiness, newProduct, query, submit } from "./helpers";

/** Drizzle wraps driver errors; the Postgres code is on the cause. */
const failsWith = (code: string) => ({ cause: expect.objectContaining({ code }) });
const DENIED = failsWith("42501");
const scope = (ctx: Ctx) => ({ businessId: ctx.business.id, userId: ctx.userId });

let a: Ctx;
let b: Ctx;
let productOfB: string;
let customerOfB: string;
const admin = new pg.Client({ connectionString: process.env.TEST_ADMIN_DATABASE_URL });

beforeAll(async () => {
  await admin.connect();
  [a, b] = [await newBusiness("A"), await newBusiness("B")];
  productOfB = await newProduct(b, { name: "Secret product" });
  customerOfB = (await execute(b, "create_customer", { name: "Secret customer" })).customerId;
});
afterAll(() => admin.end());

describe("tenant isolation", () => {
  it("protects every table: row-level security on, with a policy", async () => {
    const { rows } = await admin.query(`
      select c.relname from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
        and (not c.relrowsecurity or not exists (select 1 from pg_policy p where p.polrelid = c.oid))`);
    expect(rows).toEqual([]);
  });

  it("runs every view as the person asking, so row-level security still applies", async () => {
    const { rows } = await admin.query(`
      select relname, coalesce(reloptions::text, '') as options from pg_class where relkind = 'v' and relnamespace = 'public'::regnamespace`);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.filter((row) => !/security_invoker=(true|on)/.test(row.options))).toEqual([]);
  });

  it("links tenant tables only through keys that include business_id", async () => {
    const { rows } = await admin.query(`
      select f.conname from pg_constraint f
      join pg_attribute target on target.attrelid = f.confrelid and target.attname = 'business_id'
      where f.contype = 'f' and not target.attnum = any (f.confkey)`);
    expect(rows).toEqual([]);
  });

  it("returns nothing when no business is in scope", async () => {
    const db = await getDb();
    expect(await db.select().from(products)).toEqual([]);
    expect(await db.select().from(customers)).toEqual([]);
  });

  it("hides another business's rows from every query", async () => {
    expect(await query(a, "list_products")).toEqual([]);
    expect(await query(a, "list_customers")).toEqual([]);
    expect(await query(a, "list_activity", { entityId: productOfB })).toEqual([]);
    expect((await businessesOf(a.userId)).map((m) => m.business.name)).toEqual(["A"]);
  });

  it("rejects commands that name another business's records", async () => {
    await expect(submit(a, "adjust_stock", { productId: productOfB, countedQuantity: "1", reason: "test" })).rejects.toThrow(/not found/);
    await expect(submit(a, "record_customer_payment", { customerId: customerOfB, amount: "5", method: "cash" })).rejects.toThrow(/not found/);
  });

  it("blocks writing into, or pointing at, another business at the database level", async () => {
    await expect(
      withTenant(scope(a), (tx) => tx.insert(customers).values({ businessId: b.business.id, name: "x" })),
    ).rejects.toMatchObject(DENIED);
    await expect(
      withTenant(scope(a), (tx) =>
        tx.insert(sales).values({
          businessId: a.business.id, number: 999, customerId: customerOfB, occurredOn: "2026-01-01", subtotalMinor: 0, totalMinor: 0,
        }),
      ),
    ).rejects.toMatchObject(failsWith("23503"));
  });

  it("does not leak scope to the next user of a pooled connection", async () => {
    await withTenant(scope(b), (tx) => tx.select().from(products));
    const db = await getDb();
    const { rows } = await db.execute(sql`select app_business_id() as id`);
    expect(rows).toEqual([{ id: null }]);
  });
});

describe("immutable history", () => {
  it("denies changing posted amounts, and deleting or rewriting audit events", async () => {
    const productId = await newProduct(a);
    await execute(a, "record_sale", { items: [{ productId, quantity: "1" }], payment: { method: "cash" } });
    expect((await query(a, "list_sales", everything)).length).toBe(1);
    await expect(withTenant(scope(a), (tx) => tx.update(sales).set({ totalMinor: 1 }))).rejects.toMatchObject(DENIED);
    await expect(withTenant(scope(a), (tx) => tx.delete(sales))).rejects.toMatchObject(DENIED);
    await expect(withTenant(scope(a), (tx) => tx.delete(auditEvents))).rejects.toMatchObject(DENIED);
    await expect(admin.query("update audit_events set action = 'x'")).rejects.toMatchObject({ code: "42501" });
  });
});
