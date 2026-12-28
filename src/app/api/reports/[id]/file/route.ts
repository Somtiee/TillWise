import type { NextRequest } from "next/server";
import { z } from "zod";
import { getCtx } from "@/auth/session";
import { AppError } from "@/core/errors";
import { keepReport } from "@/reports/keep";
import { readJson, respond } from "../../../respond";

/** POST /api/reports/:id/file, with {} as its body and an Idempotency-Key. Keeps the PDF in the vault. */
export async function POST(request: NextRequest, { params }: RouteContext<"/api/reports/[id]/file">) {
  return respond(async () => {
    const ctx = await getCtx();
    await readJson(request, z.object({}));
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) throw new AppError("not_found", "Report not found");
    const key = z.uuid().safeParse(request.headers.get("idempotency-key"));
    if (!key.success) throw new AppError("invalid", "Send an Idempotency-Key header with a UUID");
    return keepReport(ctx, id.data, key.data);
  });
}
