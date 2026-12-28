import type { NextRequest } from "next/server";
import { z } from "zod";
import { getCtx } from "@/auth/session";
import { AppError } from "@/core/errors";
import { withTenant } from "@/db/tenant";
import { attachment } from "@/documents/inspect";
import { savedReport } from "@/modules/reports";
import { FORMATS } from "@/reports/catalogue";
import { reportFile } from "@/reports/file";
import { respond } from "../../../respond";

/** GET /api/reports/:id/pdf|xlsx|csv. Drawn from the saved figures, so the same report gives the same file every time. */
export async function GET(_request: NextRequest, { params }: RouteContext<"/api/reports/[id]/[format]">) {
  let answer: Response | null = null;
  const failed = await respond(async () => {
    const ctx = await getCtx();
    const asked = z.object({ id: z.uuid(), format: z.enum(FORMATS) }).safeParse(await params);
    if (!asked.success) throw new AppError("not_found", "Report not found");
    const saved = await withTenant({ businessId: ctx.business.id, userId: ctx.userId }, (tx) => savedReport({ ...ctx, tx }, asked.data.id));
    const { name, mimeType, bytes } = await reportFile(saved, asked.data.format);
    answer = new Response(new Uint8Array(bytes), {
      headers: { "content-type": mimeType, "content-length": String(bytes.length), "content-disposition": attachment(name), "content-security-policy": "default-src 'none'; sandbox", "cache-control": "private, no-store" },
    });
  });
  return answer ?? failed;
}
