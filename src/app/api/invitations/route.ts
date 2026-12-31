import { z } from "zod";
import { cookies } from "next/headers";
import { BUSINESS_COOKIE, requireIdentity } from "@/auth/session";
import { AppError } from "@/core/errors";
import { acceptInvitation, openInvitations, refuseInvitation } from "@/auth/invitations";
import { readJson, respond } from "../respond";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  return respond(async () => {
    const me = await requireIdentity();
    return { invitations: await openInvitations(me) };
  });
}
export async function POST(request: Request) {
  return respond(async () => {
    const me = await requireIdentity();
    const { invitationId, decision } = await readJson(request, z.object({ invitationId: z.uuid(), decision: z.enum(["accept", "decline"]) }));
    if (decision === "decline") { await refuseInvitation(me, invitationId); return { status: "declined" as const }; }
    const chosen = await acceptInvitation(me, invitationId);
    if (!chosen) throw new AppError("conflict", "This invitation could not be accepted");
    (await cookies()).set(BUSINESS_COOKIE, chosen.businessId, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 31_536_000 });
    return { status: "accepted" as const, ...chosen };
  });
}
