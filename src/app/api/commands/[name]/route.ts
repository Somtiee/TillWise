import { z } from "zod";
import { getCtx } from "@/auth/session";
import { AppError } from "@/core/errors";
import { submitCommand } from "@/core/operations";
import { findCommand } from "@/modules/registry";
import { readJson, respond } from "../../respond";

/** Answers "executed" or "pending_approval". Reuse the Idempotency-Key when retrying. */
export async function POST(request: Request, { params }: RouteContext<"/api/commands/[name]">) {
  return respond(async () => {
    const ctx = await getCtx();
    const key = z.uuid().safeParse(request.headers.get("idempotency-key"));
    if (!key.success) throw new AppError("invalid", "Send an Idempotency-Key header containing a UUID");
    const input = await readJson(request, z.unknown());
    const command = findCommand((await params).name);
    if (command.internal) throw new AppError("not_found", `Unknown command: ${command.name}`);
    return submitCommand(ctx, command, input, key.data);
  });
}
