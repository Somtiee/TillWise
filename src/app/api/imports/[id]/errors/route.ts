import { z } from "zod";
import { getCtx } from "@/auth/session";
import { toCsv } from "@/core/csv";
import { AppError } from "@/core/errors";
import { withTenant } from "@/db/tenant";
import { attachment } from "@/documents/inspect";
import { hasRole } from "@/core/context";
import { errorReport } from "@/modules/imports";
import { respond } from "../../../respond";

/** The rows that were not, or would not be, imported, as they were in the file, each with the reason. */
export async function GET(_request: Request, { params }: RouteContext<"/api/imports/[id]/errors">) {
  let answer: Response | null = null;
  const failed = await respond(async () => {
    const ctx = await getCtx();
    if (!hasRole(ctx.role, "manager")) throw new AppError("forbidden", "This needs the manager role");
    const id = z.uuid().safeParse((await params).id);
    if (!id.success) throw new AppError("not_found", "Import not found");
    const { rows, name } = await withTenant({ businessId: ctx.business.id, userId: ctx.userId }, (tx) => errorReport({ ...ctx, tx }, id.data));
    answer = new Response(toCsv(rows), { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": attachment(name), "cache-control": "private, no-store" } });
  });
  return answer ?? failed;
}
