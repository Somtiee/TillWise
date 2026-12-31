import { z } from "zod";
import { getCtx, requireIdentity } from "@/auth/session";
import { withTenant } from "@/db/tenant";
import { eq } from "drizzle-orm";
import { invitations } from "@/db/schema";
import { AppError } from "@/core/errors";
import { inviteMember } from "@/auth/invitations";
import { readJson, respond } from "../../../respond";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  return respond(async () => {
    const [ctx, identity] = await Promise.all([getCtx(), requireIdentity()]);
    if (ctx.role !== "owner") throw new AppError("forbidden", "Only the owner invites people");
    const { invitationId } = await readJson(request, z.object({ invitationId: z.uuid() }));
    const invitation = await withTenant({ businessId: ctx.business.id, userId: ctx.userId }, async (tx) => (await tx.select({ email: invitations.email, role: invitations.role, permissions: invitations.permissions }).from(invitations).where(eq(invitations.id, invitationId)))[0]);
    if (!invitation || invitation.role === "owner") throw new AppError("not_found", "Invitation not found");
    return inviteMember(ctx, identity, { email: invitation.email, role: invitation.role, permissions: invitation.permissions }, crypto.randomUUID());
  });
}
