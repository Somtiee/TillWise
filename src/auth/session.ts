/**
 * The only place identity enters the application. Everything downstream receives a Ctx built here
 * from the session and the memberships table, never from request parameters.
 *
 * WorkOS AuthKit is the production provider and is not connected yet: until it is, production
 * requests are refused. DEV_USER_EMAIL signs in a local user in development only.
 */
import { sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { cache } from "react";
import type { Ctx } from "@/core/context";
import { AppError } from "@/core/errors";
import { withTenant } from "@/db/tenant";
import { businessesOf, profileOf } from "@/modules/business";

export async function upsertUser(identity: { workosUserId: string; email: string; name?: string }): Promise<string> {
  return withTenant({ businessId: null, userId: null }, async (tx) => {
    const { rows } = await tx.execute<{ id: string }>(
      sql`select app_upsert_user(${identity.workosUserId}, ${identity.email}, ${identity.name ?? null}) as id`,
    );
    return rows[0]!.id;
  });
}

async function currentUserId(): Promise<string> {
  const email = process.env.DEV_USER_EMAIL;
  if (process.env.NODE_ENV === "production" || !email) throw new AppError("unauthenticated", "Sign-in is not set up yet");
  return upsertUser({ workosUserId: `dev:${email}`, email });
}

/** Remembers which business a person last worked in. It only picks among their own memberships. */
export const BUSINESS_COOKIE = "tw_business";

const getMemberships = cache(async () => {
  const userId = await currentUserId();
  return { userId, memberships: await businessesOf(userId) };
});

export const getCtx = cache(async (): Promise<Ctx> => {
  const { userId, memberships } = await getMemberships();
  const chosen = (await cookies()).get(BUSINESS_COOKIE)?.value;
  const membership = memberships.find(({ business }) => business.id === chosen) ?? memberships[0];
  if (!membership) throw new AppError("forbidden", "You are not a member of any business yet");
  return { ...membership, userId, via: "user" };
});

/** Who is signed in and every business they can switch to. For the application shell only. */
export async function getAccount() {
  const { userId, memberships } = await getMemberships();
  return { profile: await profileOf(userId), memberships };
}
