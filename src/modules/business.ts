import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { auditEvents, businesses, memberships, users } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import type { Business, Role } from "@/core/context";

const businessFields = {
  id: businesses.id,
  name: businesses.name,
  currency: businesses.currency,
  timezone: businesses.timezone,
  expenseApprovalMinor: businesses.expenseApprovalMinor,
};

export async function createBusiness(
  userId: string,
  input: Pick<Business, "name" | "currency" | "timezone"> &
    Partial<Pick<Business, "expenseApprovalMinor">> & { workosOrganizationId?: string },
): Promise<Business> {
  const id = randomUUID();
  return withTenant({ businessId: id, userId }, async (tx) => {
    const [business] = await tx
      .insert(businesses)
      .values({ id, ...input })
      .returning(businessFields);
    await tx.insert(memberships).values({ businessId: id, userId, role: "owner" });
    await tx.insert(auditEvents).values({
      businessId: id,
      actor: "user",
      userId,
      action: "business.created",
      entityType: "business",
      entityId: id,
      details: { name: input.name },
    });
    return business!;
  });
}

/** Businesses the user belongs to, oldest first. */
export async function businessesOf(userId: string): Promise<{ business: Business; role: Role }[]> {
  return withTenant({ businessId: null, userId }, (tx) =>
    tx
      .select({ business: businessFields, role: memberships.role })
      .from(memberships)
      .innerJoin(businesses, eq(businesses.id, memberships.businessId))
      .where(eq(memberships.userId, userId))
      .orderBy(memberships.createdAt),
  );
}

export async function profileOf(userId: string): Promise<{ email: string; name: string | null }> {
  return withTenant({ businessId: null, userId }, async (tx) => {
    const [user] = await tx.select({ email: users.email, name: users.name }).from(users).where(eq(users.id, userId));
    return user!;
  });
}
