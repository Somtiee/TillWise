import type { NextRequest } from "next/server";
import { z } from "zod";
import { getCtx } from "@/auth/session";
import { today } from "@/core/context";
import { AppError } from "@/core/errors";
import { withTenant } from "@/db/tenant";
import { attachment } from "@/documents/inspect";
import { zipFiles } from "@/documents/zip";
import { savedReport } from "@/modules/reports";
import { FORMATS } from "@/reports/catalogue";
import { reportFile } from "@/reports/file";
import { respond } from "../../respond";

const MAX_REPORTS = 20;

/** GET /api/reports/zip?ids=a,b&formats=pdf,xlsx */
export async function GET(request: NextRequest) {
  let answer: Response | null = null;
  const failed = await respond(async () => {
    const ctx = await getCtx();
    const list = (name: string) => [...new Set((request.nextUrl.searchParams.get(name) ?? "").split(",").filter(Boolean))];
    const asked = z.object({ ids: z.array(z.uuid()).min(1).max(MAX_REPORTS), formats: z.array(z.enum(FORMATS)).min(1) }).safeParse({ ids: list("ids"), formats: request.nextUrl.searchParams.has("formats") ? list("formats") : ["pdf"] });
    if (!asked.success) throw new AppError("invalid", `Choose between 1 and ${MAX_REPORTS} reports`);
    const files = [];
    for (const id of asked.data.ids) {
      const saved = await withTenant({ businessId: ctx.business.id, userId: ctx.userId }, (tx) => savedReport({ ...ctx, tx }, id));
      for (const format of asked.data.formats) files.push(await reportFile(saved, format));
    }
    const name = `${ctx.business.isDemo ? "demo-" : ""}reports-${today(ctx.business.timezone)}.zip`;
    answer = new Response(new Uint8Array(zipFiles(files)), { headers: { "content-type": "application/zip", "content-disposition": attachment(name), "cache-control": "private, no-store" } });
  });
  return answer ?? failed;
}
