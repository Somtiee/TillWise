import type { NextRequest } from "next/server";
import { z } from "zod";
import { getCtx } from "@/auth/session";
import { today } from "@/core/context";
import { AppError } from "@/core/errors";
import { withTenant } from "@/db/tenant";
import { attachment } from "@/documents/inspect";
import { MAX_ZIP_FILES, zipFiles } from "@/documents/zip";
import { locateFile } from "@/modules/documents";
import { storeNamed } from "@/storage";
import { respond } from "../../respond";

/** GET /api/documents/zip?ids=a,b,c */
export async function GET(request: NextRequest) {
  let answer: Response | null = null;
  const failed = await respond(async () => {
    const ctx = await getCtx();
    const ids = z.array(z.uuid()).min(1).max(MAX_ZIP_FILES).safeParse([...new Set((request.nextUrl.searchParams.get("ids") ?? "").split(",").filter(Boolean))]);
    if (!ids.success) throw new AppError("invalid", `Choose between 1 and ${MAX_ZIP_FILES} documents`);
    const files = await withTenant({ businessId: ctx.business.id, userId: ctx.userId }, async (tx) => {
      const found = [];
      for (const id of ids.data) found.push(await locateFile({ ...ctx, tx }, id));
      return found;
    });
    const loaded = [];
    for (const file of files) loaded.push({ name: file.fileName, bytes: await storeNamed(file.provider).get(file.storageId) });
    const name = `${ctx.business.isDemo ? "demo-" : ""}documents-${today(ctx.business.timezone)}.zip`;
    answer = new Response(new Uint8Array(zipFiles(loaded)), { headers: { "content-type": "application/zip", "content-disposition": attachment(name), "cache-control": "private, no-store" } });
  });
  return answer ?? failed;
}
