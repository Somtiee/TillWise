import { z } from "zod";
import { getCtx } from "@/auth/session";
import { AppError } from "@/core/errors";
import { decideApproval } from "@/core/operations";
import { findCommand } from "@/modules/registry";
import { readJson, respond } from "../../respond";

const decisionInput = z.object({ decision: z.enum(["approve", "reject"]), note: z.string().trim().max(300).optional() });

export async function POST(request: Request, { params }: RouteContext<"/api/approvals/[id]">) {
  return respond(async () => {
    const ctx = await getCtx();
    const { decision, note } = await readJson(request, decisionInput);
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) throw new AppError("not_found", "Approval not found");
    return decideApproval(ctx, findCommand, id.data, decision, note);
  });
}
