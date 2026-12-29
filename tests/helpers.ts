import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { memberships } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import type { Ctx, Role } from "@/core/context";
import { decideApproval, type Outcome, runQuery, submitCommand } from "@/core/operations";
import { createBusiness } from "@/modules/business";
import { findCommand, findQuery } from "@/modules/registry";

export async function newUser(): Promise<string> {
  const key = randomUUID();
  return withTenant({ businessId: null, userId: null }, async (tx) => {
    const { rows } = await tx.execute<{ id: string }>(
      sql`select app_upsert_user(${key}, ${`${key}@example.test`}, null) as id`,
    );
    return rows[0]!.id;
  });
}

export async function newBusiness(name = "Test Shop"): Promise<Ctx> {
  const userId = await newUser();
  const business = await createBusiness(userId, {
    name,
    category: "retail",
    country: "NG",
    currency: "NGN",
    timezone: "Africa/Lagos",
    expenseApprovalMinor: 10_000_00,
  });
  return { business, userId, role: "owner", via: "user" };
}

export async function addMember(owner: Ctx, role: Role): Promise<Ctx> {
  const userId = await newUser();
  await withTenant({ businessId: owner.business.id, userId: owner.userId }, (tx) =>
    tx.insert(memberships).values({ businessId: owner.business.id, userId, role }),
  );
  return { ...owner, userId, role };
}

export const submit = (ctx: Ctx, name: string, input: unknown, key: string = randomUUID()) =>
  submitCommand(ctx, findCommand(name), input, key);

export async function execute(ctx: Ctx, name: string, input: unknown): Promise<any> {
  const outcome = await submit(ctx, name, input);
  if (outcome.status !== "executed") throw new Error(`Expected ${name} to execute: ${JSON.stringify(outcome)}`);
  return outcome.result;
}

export const query = (ctx: Ctx, name: string, input: unknown = {}): Promise<any> => runQuery(ctx, findQuery(name), input);

export const decide = (ctx: Ctx, outcome: Outcome, decision: "approve" | "reject") => {
  if (outcome.status !== "pending_approval") throw new Error("Nothing to decide");
  return decideApproval(ctx, findCommand, outcome.approvalId, decision);
};

export const newProduct = async (ctx: Ctx, fields: object = {}): Promise<string> =>
  (await execute(ctx, "create_product", {
    name: "Rice",
    unit: "bag",
    salePrice: "1500",
    costPrice: "1000",
    openingStock: "10",
    ...fields,
  })).productId;

export const everything = { from: "2000-01-01", to: "2100-01-01" };

/** The owner's yes to AI, as the session would carry it on the next request. */
export async function allowAi(owner: Ctx, agreedTo: string): Promise<Ctx> {
  await execute(owner, "set_ai_answers", { on: true, agreedTo });
  return { ...owner, business: { ...owner.business, preferences: { ...owner.business.preferences, ai: agreedTo } } };
}
