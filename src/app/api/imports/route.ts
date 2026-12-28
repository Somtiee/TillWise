import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getCtx } from "@/auth/session";
import { hasRole } from "@/core/context";
import { AppError } from "@/core/errors";
import { submitCommand } from "@/core/operations";
import { withTenant } from "@/db/tenant";
import { familyOf } from "@/documents/inspect";
import { readTable } from "@/documents/table";
import { MAX_IMPORT_ROWS } from "@/imports/fields";
import { IMPORT_KINDS } from "@/imports/types";
import { locateFile } from "@/modules/documents";
import { createImport } from "@/modules/imports";
import { storeNamed } from "@/storage";
import { readJson, respond } from "../respond";

/** Opens a stored spreadsheet and starts an import from it. */
export async function POST(request: Request) {
  return respond(async () => {
    const ctx = await getCtx();
    if (!hasRole(ctx.role, "manager")) throw new AppError("forbidden", "This needs the manager role");
    const { documentId, kind } = await readJson(request, z.object({ documentId: z.uuid(), kind: z.enum(IMPORT_KINDS) }));
    const file = await withTenant({ businessId: ctx.business.id, userId: ctx.userId }, (tx) => locateFile({ ...ctx, tx }, documentId));
    const family = familyOf(file.mimeType);
    if (family !== "excel" && family !== "csv") throw new AppError("invalid", "Only Excel (.xlsx) and CSV files can be imported");
    const sheets = (await readTable(family, await storeNamed(file.provider).get(file.storageId))).filter((sheet) => sheet.rows.length);
    if (!sheets.length) throw new AppError("invalid", "There is nothing in this spreadsheet");
    if (sheets.some((sheet) => sheet.rows.length > MAX_IMPORT_ROWS + 15)) throw new AppError("invalid", `Import up to ${MAX_IMPORT_ROWS.toLocaleString("en")} rows at a time. Split the file and import each part`);
    const outcome = await submitCommand(ctx, createImport, { documentId, kind, sheets }, randomUUID());
    if (outcome.status !== "executed") throw new AppError("conflict", "The import could not be started");
    return outcome.result;
  });
}
