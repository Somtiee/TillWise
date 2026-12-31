/** Reads a stored document and files what it found for a person to check. Every step it takes is a command, so the history shows it. */
import { log } from "@/core/log";
import { randomUUID } from "node:crypto";
import { isNull } from "drizzle-orm";
import type { Ctx } from "@/core/context";
import { AppError } from "@/core/errors";
import { submitCommand } from "@/core/operations";
import { customers, suppliers } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import { finishReading, loadDocument, locateFile, startReading } from "@/modules/documents";
import { READABLE_CATEGORIES } from "./categories";
import { openFile } from "./files";
import { rulesFinder } from "./find";
import { familyOf } from "./inspect";
import { readerFor, tidy } from "./read";

export const WAITING = "It is a picture or a scan. TILLWISE cannot read those yet, so it waits here. You can type in the details yourself.";

const READ_LIMIT_MS = 45_000;
const inTime = <T>(work: Promise<T>) => {
  let timer: NodeJS.Timeout;
  const limit = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new AppError("unavailable", "Reading this file took too long")), READ_LIMIT_MS); });
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
};

export async function processDocument(ctx: Ctx, documentId: string): Promise<void> {
  const run = (command: typeof startReading, input: object) => submitCommand(ctx, command, input, randomUUID());
  await run(startReading, { documentId });
  try {
    const { document, file, names } = await withTenant({ businessId: ctx.business.id, userId: ctx.userId }, async (tx) => ({
      document: await loadDocument({ ...ctx, tx }, documentId),
      file: await locateFile({ ...ctx, tx }, documentId),
      names: {
        suppliers: (await tx.select({ name: suppliers.name }).from(suppliers).where(isNull(suppliers.archivedAt))).map((row) => row.name),
        customers: (await tx.select({ name: customers.name }).from(customers).where(isNull(customers.archivedAt))).map((row) => row.name),
      },
    }));
    const family = familyOf(document.mimeType);
    const reader = readerFor(family);
    if (!reader) return void (await run(finishReading, { documentId, outcome: "no_text", method: "none", reason: WAITING }));
    const pages = tidy(await inTime(openFile(ctx, file).then((bytes) => reader.read(bytes))));
    // A scan saved as a PDF has pages but next to no words on them.
    if (family === "pdf" && pages.reduce((total, page) => total + page.text.replace(/\s/g, "").length, 0) < 20) {
      return void (await run(finishReading, { documentId, outcome: "no_text", method: reader.name, reason: WAITING }));
    }
    const looksUseful = READABLE_CATEGORIES.includes(document.kind) || (document.kind === "general" && ["pdf", "word"].includes(family));
    const fields = looksUseful && document.origin === "uploaded"
      ? await rulesFinder.find(pages, { kind: document.kind, currency: ctx.business.currency, dateOrder: ["US", "PH"].includes(ctx.business.country) ? "mdy" : "dmy", businessName: ctx.business.name, ...names })
      : null;
    await run(finishReading, { documentId, outcome: "read", method: fields ? rulesFinder.name : reader.name, pages, fields });
  } catch (error) {
    if (!(error instanceof AppError)) log("error", "reading failed", { document: documentId, error });
    const reason = error instanceof AppError ? error.message : "The file could not be read. It may be damaged or protected with a password";
    await run(finishReading, { documentId, outcome: "failed", method: "none", reason });
  }
}
