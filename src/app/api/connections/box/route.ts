import { z } from "zod";
import { getCtx } from "@/auth/session";
import { hasRole } from "@/core/context";
import { AppError } from "@/core/errors";
import { checkBox, moveFiles } from "@/documents/files";
import { currentStore } from "@/storage";
import { forgetConnectors } from "@/integrations/gateway";
import { readJson, respond } from "../../respond";

/** Checks this business's folders in Box, or moves files kept elsewhere into Box a few at a time. */
export async function POST(request: Request) {
  return respond(async () => {
    const ctx = await getCtx();
    const { action } = await readJson(request, z.object({ action: z.enum(["check", "move"]) }));
    if (!hasRole(ctx.role, action === "move" ? "owner" : "manager")) throw new AppError("forbidden", action === "move" ? "Only the owner can move files" : "This needs the manager role");
    forgetConnectors();
    if (action === "check") return checkBox(ctx);
    if (currentStore().name !== "box") throw new AppError("conflict", "New files do not go to Box yet, so there is nowhere to move these to");
    return moveFiles(ctx);
  });
}
