/**
 * The only place identity enters the application. Everything downstream receives a Ctx built here
 * from the session and the memberships table, never from request parameters.
 *
 * `getCtx()` picks the user's current business (the cookie's choice, verified against their own
 * memberships, else the first one they belong to). The business id is never trusted from the
 * client: it is matched against a `memberships` row on every request.
 *
 * `requireIdentity()` is for routes and pages that are not the sign-in screen itself. Pages that
 * might not have a membership yet (sign-in, onboarding, errors) use `getIdentity()` directly.
 */
import { sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { cache } from "react";
import type { Ctx } from "@/core/context";
import { AppError } from "@/core/errors";
import { withTenant } from "@/db/tenant";
import { businessesOf, profileOf } from "@/modules/business";
import { getIdentity, type Identity } from "./provider";

export { getIdentity } from "./provider";

export async function upsertUser(identity: Identity): Promise<string> {
  return withTenant({ businessId: null, userId: null }, async (tx) => {
    const { rows } = await tx.execute<{ id: string }>(
      sql`select app_upsert_user(${identity.workosUserId}, ${identity.email}, ${identity.name ?? null}) as id`,
    );
    return rows[0]!.id;
  });
}

/** Identity + user row. Throws unauthenticated rather than returning null. */
export const requireIdentity = cache(async (): Promise<Identity & { userId: string }> => {
  const identity = await getIdentity();
  if (!identity) throw new AppError("unauthenticated", "Please sign in to continue");
  const userId = await upsertUser(identity);
  return { ...identity, userId };
});

/** Remembers which business a person last worked in. It only picks among their own memberships. */
export const BUSINESS_COOKIE = "tw_business";

const getMemberships = cache(async () => {
  const { userId } = await requireIdentity();
  return { userId, memberships: await businessesOf(userId) };
});

export const getCtx = cache(async (): Promise<Ctx> => {
  const { userId, memberships } = await getMemberships();
  const chosen = (await cookies()).get(BUSINESS_COOKIE)?.value;
  const membership = memberships.find(({ business }) => business.id === chosen) ?? memberships[0];
  if (!membership) throw new AppError("onboarding_required", "Set up your business to continue");
  return { ...membership, userId, via: "user" };
});

/** Who is signed in and every business they can switch to. For the application shell only. */
export async function getAccount() {
  const { userId, memberships } = await getMemberships();
  return { profile: await profileOf(userId), memberships };
}
