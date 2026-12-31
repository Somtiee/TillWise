import { z } from "zod";
import { getCtx, requireIdentity } from "@/auth/session";
import { AppError } from "@/core/errors";
import { inviteMember } from "@/auth/invitations";
import { readJson, respond } from "../../respond";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const body = z.object({ email: z.string().trim().toLowerCase(), role: z.enum(["manager", "staff"]), permissions: z.record(z.string(), z.boolean()).default({}) });

export async function POST(request: Request) {
  return respond(async () => {
    const [ctx, identity] = await Promise.all([getCtx(), requireIdentity()]);
    if (ctx.role !== "owner") throw new AppError("forbidden", "Only the owner invites people");
    const key = request.headers.get("idempotency-key") ?? crypto.randomUUID();
    const input = await readJson(request, body);
    return inviteMember(ctx, identity, input, key);
  });
}
