import { z } from "zod";
import { getCtx } from "@/auth/session";
import { runChecks } from "@/background/run";
import { AppError } from "@/core/errors";
import { backgroundOn } from "@/modules/background";
import { readJson, respond } from "../respond";

/** Runs this business's scheduled checks now, for its owner. The same checks, with the same limits, as the scheduled round. */
export async function POST(request: Request) {
  return respond(async () => {
    const ctx = await getCtx();
    if (ctx.role !== "owner") throw new AppError("forbidden", "Only the owner can run these");
    await readJson(request, z.object({}));
    if (!backgroundOn(ctx.business)) throw new AppError("conflict", "Scheduled checks are off. Switch them on first");
    return { ran: await runChecks(ctx, "person") };
  });
}
