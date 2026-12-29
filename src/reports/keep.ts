/** Puts a report's PDF in the vault, linked to the record it is about. */
import type { Ctx } from "@/core/context";
import { AppError } from "@/core/errors";
import { submitCommand } from "@/core/operations";
import { withTenant } from "@/db/tenant";
import type { LinkType } from "@/documents/categories";
import { uploadDocument } from "@/documents/upload";
import { earlierCopy, fileReport, savedReport } from "@/modules/reports";
import { reportSpec } from "./catalogue";
import { reportFile } from "./file";

export async function keepReport(ctx: Ctx, reportId: string, key: string): Promise<{ documentId: string }> {
  const { saved, newerThan } = await withTenant({ businessId: ctx.business.id, userId: ctx.userId }, async (tx) => {
    const saved = await savedReport({ ...ctx, tx }, reportId);
    return { saved, newerThan: await earlierCopy({ ...ctx, tx }, saved.stamp) };
  });
  if (saved.documentId) return { documentId: saved.documentId };
  const { name, mimeType, bytes } = await reportFile(saved, "pdf");
  const { params, stamp, doc } = saved;
  const link: { type: LinkType; id: string } | undefined = params.saleId ? { type: "sale", id: params.saleId } : params.orderId ? { type: "order", id: params.orderId } : undefined;
  const uploaded = await uploadDocument(ctx, {
    fileName: name, claimedType: mimeType, bytes, key, origin: "generated", title: `${doc.title} ${stamp.reference}${stamp.revision > 1 ? ` revision ${stamp.revision}` : ""}`,
    kind: reportSpec(saved.kind).category, reference: stamp.reference, customerId: params.customerId, supplierId: params.supplierId, documentDate: doc.period?.to, link, newerThan,
  });
  if (uploaded.status !== "stored") throw new AppError("conflict", "It is already in your documents");
  const filed = await submitCommand(ctx, fileReport, { reportId, documentId: uploaded.documentId }, `${key}:file`);
  if (filed.status !== "executed") throw new AppError("conflict", "It could not be filed");
  return { documentId: uploaded.documentId };
}
