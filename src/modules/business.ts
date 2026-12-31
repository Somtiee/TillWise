import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { auditEvents, businesses, memberships, users } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import type { Business, Role } from "@/core/context";
import type { Permissions } from "@/core/permissions";
import { addDefaults } from "./defaults";

const businessFields = {
  id: businesses.id,
  name: businesses.name,
  category: businesses.category,
  country: businesses.country,
  currency: businesses.currency,
  timezone: businesses.timezone,
  address: businesses.address,
  logoUrl: businesses.logoUrl,
  preferences: businesses.preferences,
  expenseApprovalMinor: businesses.expenseApprovalMinor,
  isDemo: businesses.isDemo,
};

export interface NewBusinessInput {
  name: string;
  category: string;
  country: string;
  currency: string;
  timezone: string;
  address?: string | null;
  logoUrl?: string | null;
  preferences?: Record<string, unknown>;
  expenseApprovalMinor?: number;
  workosOrganizationId?: string;
  isDemo?: boolean;
}

export async function createBusiness(userId: string, input: NewBusinessInput): Promise<Business> {
  const id = randomUUID();
  return withTenant({ businessId: id, userId }, async (tx) => {
    const [business] = await tx
      .insert(businesses)
      .values({
        id,
        name: input.name,
        category: input.category,
        country: input.country,
        currency: input.currency,
        timezone: input.timezone,
        address: input.address ?? null,
        logoUrl: input.logoUrl ?? null,
        preferences: input.preferences ?? {},
        expenseApprovalMinor: input.expenseApprovalMinor ?? 0,
        workosOrganizationId: input.workosOrganizationId,
        isDemo: input.isDemo ?? false,
      })
      .returning(businessFields);
    await tx.insert(memberships).values({ businessId: id, userId, role: "owner" });
    await addDefaults(tx, id);
    await tx.insert(auditEvents).values({
      businessId: id,
      actor: "user",
      userId,
      action: "business.created",
      entityType: "business",
      entityId: id,
      details: { name: input.name, category: input.category, country: input.country, currency: input.currency },
    });
    return business!;
  });
}

/** Businesses the user belongs to now, oldest first. */
export async function businessesOf(userId: string): Promise<{ business: Business; role: Role; permissions: Permissions }[]> {
  return withTenant({ businessId: null, userId }, (tx) =>
    tx
      .select({ business: businessFields, role: memberships.role, permissions: memberships.permissions })
      .from(memberships)
      .innerJoin(businesses, eq(businesses.id, memberships.businessId))
      .where(and(eq(memberships.userId, userId), isNull(memberships.removedAt)))
      .orderBy(memberships.createdAt),
  );
}

export async function profileOf(userId: string): Promise<{ email: string; name: string | null }> {
  return withTenant({ businessId: null, userId }, async (tx) => {
    const [user] = await tx.select({ email: users.email, name: users.name }).from(users).where(eq(users.id, userId));
    return user!;
  });
}
