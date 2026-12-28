/**
 * Auth and onboarding tests. They talk to the real database using the same helpers that the
 * integration suites use, and they call into provider/session code directly — no WorkOS calls
 * ever leave the test, because dev mode is active during `pnpm test`.
 */
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { withTenant } from "@/db/tenant";
import { memberships } from "@/db/schema";
import { eq } from "drizzle-orm";
import { businessesOf, createBusiness } from "@/modules/business";
import { upsertUser } from "@/auth/session";
import { getIdentity, inDevMode, workosConfigured } from "@/auth/provider";

async function freshUser() {
  const key = randomUUID();
  return upsertUser({ workosUserId: key, email: `${key}@example.test`, name: "Test Owner" });
}

describe("provider mode", () => {
  it("picks dev mode under AUTH_MODE=dev when NODE_ENV is not production", () => {
    const beforeNode = process.env.NODE_ENV;
    const beforeMode = process.env.AUTH_MODE;
    (process.env as Record<string,string>).NODE_ENV = "test";
    process.env.AUTH_MODE = "dev";
    try {
      expect(inDevMode()).toBe(true);
    } finally {
      (process.env as Record<string,string>).NODE_ENV = beforeNode;
      process.env.AUTH_MODE = beforeMode;
    }
  });

  it("refuses dev mode in production, even if the env says so", () => {
    const beforeNode = process.env.NODE_ENV;
    const beforeMode = process.env.AUTH_MODE;
    (process.env as Record<string,string>).NODE_ENV = "production";
    process.env.AUTH_MODE = "dev";
    try {
      expect(() => inDevMode()).toThrow(/local-only/);
    } finally {
      (process.env as Record<string,string>).NODE_ENV = beforeNode;
      process.env.AUTH_MODE = beforeMode;
    }
  });

  it("knows WorkOS is unconfigured when any of the three variables is missing", () => {
    const keys = ["WORKOS_CLIENT_ID", "WORKOS_API_KEY", "WORKOS_COOKIE_PASSWORD"] as const;
    const before = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
    try {
      for (const key of keys) delete process.env[key];
      expect(workosConfigured()).toBe(false);
      for (const key of keys) process.env[key] = "x".repeat(40);
      expect(workosConfigured()).toBe(true);
      delete process.env.WORKOS_CLIENT_ID;
      expect(workosConfigured()).toBe(false);
    } finally {
      for (const key of keys) {
        if (before[key] === undefined) delete process.env[key];
        else process.env[key] = before[key];
      }
    }
  });

  it("returns an identity for the dev user without touching WorkOS", async () => {
    const before = { ...process.env };
    process.env.DEV_USER_EMAIL = "me@example.test";
    process.env.AUTH_MODE = "dev";
    (process.env as Record<string,string>).NODE_ENV = "test";
    try {
      const identity = await getIdentity();
      expect(identity).toMatchObject({ email: "me@example.test", workosUserId: "dev:me@example.test" });
    } finally {
      process.env.DEV_USER_EMAIL = before.DEV_USER_EMAIL;
      process.env.AUTH_MODE = before.AUTH_MODE;
      (process.env as Record<string,string>).NODE_ENV = before.NODE_ENV;
    }
  });

  it("returns null without AUTH_MODE=dev when WorkOS is also unconfigured", async () => {
    const before = { ...process.env };
    delete process.env.AUTH_MODE;
    delete process.env.WORKOS_CLIENT_ID;
    delete process.env.WORKOS_API_KEY;
    delete process.env.WORKOS_COOKIE_PASSWORD;
    try {
      expect(await getIdentity()).toBeNull();
    } finally {
      process.env.AUTH_MODE = before.AUTH_MODE;
      process.env.WORKOS_CLIENT_ID = before.WORKOS_CLIENT_ID;
      process.env.WORKOS_API_KEY = before.WORKOS_API_KEY;
      process.env.WORKOS_COOKIE_PASSWORD = before.WORKOS_COOKIE_PASSWORD;
    }
  });
});

describe("onboarding and workspace", () => {
  beforeEach(() => {
    (process.env as Record<string,string>).NODE_ENV = "test";
    process.env.AUTH_MODE = "dev";
  });

  it("stores the fields collected during onboarding and makes the user an owner", async () => {
    const userId = await freshUser();
    const business = await createBusiness(userId, {
      name: "Kora Provisions",
      category: "retail",
      country: "NG",
      currency: "NGN",
      timezone: "Africa/Lagos",
      address: "12 Market Road",
      preferences: { recordLowStock: true, approvalMinor: 5_000_00 },
      expenseApprovalMinor: 5_000_00,
    });
    expect(business).toMatchObject({
      name: "Kora Provisions",
      category: "retail",
      country: "NG",
      currency: "NGN",
      address: "12 Market Road",
      expenseApprovalMinor: 5_000_00,
    });
    expect(business.preferences).toEqual({ recordLowStock: true, approvalMinor: 5_000_00 });
    const list = await businessesOf(userId);
    expect(list).toHaveLength(1);
    expect(list[0]?.role).toBe("owner");
  });

  it("keeps two users and their businesses apart — a user never sees the other's membership", async () => {
    const [aliceId, bobId] = [await freshUser(), await freshUser()];
    await createBusiness(aliceId, {
      name: "Alice's shop",
      category: "retail",
      country: "NG",
      currency: "NGN",
      timezone: "Africa/Lagos",
    });
    await createBusiness(bobId, {
      name: "Bob's shop",
      category: "services",
      country: "GH",
      currency: "GHS",
      timezone: "Africa/Accra",
    });
    const alice = await businessesOf(aliceId);
    const bob = await businessesOf(bobId);
    expect(alice.map((m) => m.business.name)).toEqual(["Alice's shop"]);
    expect(bob.map((m) => m.business.name)).toEqual(["Bob's shop"]);

    // Try to forge a membership for alice into bob's business: RLS refuses because the row's
    // business_id does not match the current app.business_id setting.
    await expect(
      withTenant({ businessId: alice[0]!.business.id, userId: aliceId }, (tx) =>
        tx.insert(memberships).values({ businessId: bob[0]!.business.id, userId: aliceId, role: "owner" }),
      ),
    ).rejects.toThrow();
    // And the membership row is still absent.
    const unchanged = await withTenant({ businessId: null, userId: bobId }, (tx) =>
      tx.select().from(memberships).where(eq(memberships.businessId, bob[0]!.business.id)),
    );
    expect(unchanged).toHaveLength(1);
    expect(unchanged[0]?.userId).toBe(bobId);
  });

  it("returns new memberships oldest first, so the first one becomes the default workspace", async () => {
    const userId = await freshUser();
    await createBusiness(userId, {
      name: "First business",
      category: "retail",
      country: "NG",
      currency: "NGN",
      timezone: "Africa/Lagos",
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    await createBusiness(userId, {
      name: "Second business",
      category: "wholesale",
      country: "GH",
      currency: "GHS",
      timezone: "Africa/Accra",
    });
    const list = await businessesOf(userId);
    expect(list.map((m) => m.business.name)).toEqual(["First business", "Second business"]);
  });
});
