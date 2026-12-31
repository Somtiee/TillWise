/**
 * Reports and business papers. Making one freezes what the records said at that moment. Making it again adds a revision
 * and leaves the earlier one as it was, so what was sent to someone can always be found and compared with today.
 */
import { createHash } from "node:crypto";
import { and, count, desc, eq, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { reports, sales, users } from "@/db/schema";
import { type Ctx, dateInput, type TxCtx } from "@/core/context";
import { can } from "@/core/permissions";
import { AppError } from "@/core/errors";
import { money } from "@/core/money";
import { defineCommand, defineQuery } from "@/core/operations";
import { buildReport, checkParams } from "@/reports/build";
import { DEFAULT_OPTIONS, isPaper, isSnapshot, REPORT_KINDS, type ReportKind, type ReportOptions, type ReportParams, reportSpec } from "@/reports/catalogue";
import type { ReportDoc } from "@/reports/doc";
import type { SavedReport } from "@/reports/file";
import { trimDoc } from "@/reports/format";
import { locateFile } from "./documents";
import { currentLogo } from "./profile";
import { idInput, nextNumber, pageInput, pageSizeInput } from "./shared";

const paramsInput = z.object({
  from: dateInput.optional(),
  to: dateInput.optional(),
  customerId: idInput.optional(),
  supplierId: idInput.optional(),
  saleId: idInput.optional(),
  paymentId: idInput.optional(),
  orderId: idInput.optional(),
  draftId: idInput.optional(),
  quotationIds: z.array(idInput).max(6).optional(),
  productCategoryId: idInput.optional(),
  expenseCategory: z.string().max(60).optional(),
  validUntil: dateInput.optional(),
});
const optionsInput = z.object({
  hiddenSections: z.array(z.string().max(40)).max(20).default([]),
  hiddenColumns: z.array(z.string().max(80)).max(100).default([]),
  dateStyle: z.enum(["long", "numeric", "iso"]).default("long"),
  moneyStyle: z.enum(["symbol", "code", "plain"]).default("symbol"),
});
const kindInput = z.enum(REPORT_KINDS).describe(`Which one: ${REPORT_KINDS.join(", ")}`);
const requestInput = z.object({
  kind: kindInput,
  params: paramsInput.default({}).describe("Dates default to this month. Statements need customerId or supplierId, sales_invoice needs saleId, payment_receipt paymentId, purchase_order orderId, customer_quotation draftId"),
  options: optionsInput.default(DEFAULT_OPTIONS),
});

const STAFF_KINDS = REPORT_KINDS.filter((kind) => reportSpec(kind).staff);
function requireKind(ctx: Ctx, kind: string) {
  if (!can(ctx, "see_finances") && !(STAFF_KINDS as string[]).includes(kind)) throw new AppError("forbidden", "You need permission to see finances for this report. The owner can give it to a manager or staff");
}
const visible = (ctx: Ctx) => (can(ctx, "see_finances") ? undefined : inArray(reports.kind, STAFF_KINDS));

interface Request { params: ReportParams; options: ReportOptions }
/** The same words in the same order whoever asks, so that asking twice for one thing is recognised as one thing. */
const tidy = (params: ReportParams) => Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined).sort(([a], [b]) => a.localeCompare(b))) as ReportParams;
const hashOf = (doc: ReportDoc) => createHash("sha256").update(JSON.stringify(doc)).digest("hex");
const subjectOf = (params: ReportParams) => params.saleId ?? params.paymentId ?? params.orderId ?? params.draftId ?? params.customerId ?? params.supplierId ?? null;
const make = async (ctx: TxCtx, kind: ReportKind, params: ReportParams, options: ReportOptions) => trimDoc(await buildReport(ctx, kind, params), options);

/** An invoice is numbered after its sale and an order after itself. The rest are numbered as they are first made. */
async function numberFor(ctx: TxCtx, kind: ReportKind, doc: ReportDoc, params: ReportParams): Promise<string> {
  const { prefix } = reportSpec(kind);
  const padded = (value: number) => `${prefix}-${String(value).padStart(6, "0")}`;
  if (kind === "sales_invoice") return padded(Number(doc.facts.find((fact) => fact.label === "Sale")!.value));
  if (kind === "purchase_order") {
    const { rows } = await ctx.tx.execute<{ number: number }>(sql`select number from purchase_orders where id = ${params.orderId}`);
    return padded(rows[0]!.number);
  }
  return padded(await nextNumber(ctx, `report_${prefix.toLowerCase()}`));
}

export const previewReport = defineQuery({
  name: "preview_report",
  description: "What a report would say now, without keeping it.",
  input: requestInput,
  minRole: "staff",
  copilot: false,
  async run(ctx, { kind, params, options }) {
    requireKind(ctx, kind);
    const checked = checkParams(ctx, kind, params);
    const doc = await buildReport(ctx, kind, checked);
    return { params: checked, doc: trimDoc(doc, options), outline: doc.sections.map(({ key, title, columns }) => ({ key, title, columns: columns.map((column) => ({ key: column.key, label: column.label })) })), hasSummary: doc.summary.length > 0 };
  },
});

export const generateReport = defineCommand({
  name: "generate_report",
  description:
    "Make a report, statement, invoice, receipt, purchase order or quotation from the records and keep a copy, ready to download as PDF, Excel or CSV. It changes no records and sends nothing to anyone.",
  input: requestInput,
  minRole: "staff",
  financial: false,
  // Reports are for the business itself. Invoices, receipts, orders and quotations go to someone else in its name.
  harmless: ({ kind }) => !isPaper(kind),
  async prepare(ctx, input) {
    requireKind(ctx, input.kind);
    const params = checkParams(ctx, input.kind, input.params);
    const [sale] = params.saleId ? await ctx.tx.select().from(sales).where(eq(sales.id, params.saleId)) : [];
    const about = sale ? ` for sale ${sale.number}, ${money(sale.totalMinor, ctx.business.currency).display}` : "";
    return { input: { ...input, params }, summary: `Make ${reportSpec(input.kind).title.toLowerCase()}${about}`, sensitive: null };
  },
  async run(ctx, { kind, params: asked, options }) {
    requireKind(ctx, kind);
    const params = tidy(checkParams(ctx, kind, asked));
    const doc = await make(ctx, kind, params, options);
    // One at a time for each subject, so that two people making the same paper get two revisions and not one number twice.
    await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`report:${ctx.business.id}:${kind}:${JSON.stringify(params)}`}, 0))`);
    const [last] = isSnapshot(kind) ? [] : await ctx.tx
      .select({ reference: reports.reference, revision: reports.revision })
      .from(reports)
      .where(and(eq(reports.kind, kind), sql`${reports.request} -> 'params' = ${JSON.stringify(params)}::jsonb`))
      .orderBy(desc(reports.revision))
      .limit(1);
    const reference = last?.reference ?? (await numberFor(ctx, kind, doc, params));
    const revision = (last?.revision ?? 0) + 1;
    const [report] = await ctx.tx
      .insert(reports)
      .values({
        businessId: ctx.business.id, kind, reference, revision, title: doc.title, periodStart: doc.period?.from ?? null, periodEnd: doc.period?.to ?? null,
        subjectId: subjectOf(params), request: { params, options }, figures: doc, contentHash: hashOf(doc), createdBy: ctx.userId,
      })
      .returning({ id: reports.id });
    return { result: { reportId: report!.id, reference, revision }, audit: { action: "report.generated", entityType: "report", entityId: report!.id, details: { kind, reference, revision, params } } };
  },
});

const latest = sql<boolean>`not exists (select 1 from reports newer where newer.business_id = "reports"."business_id" and newer.reference = "reports"."reference" and newer.revision > "reports"."revision")`;

export const listReports = defineQuery({
  name: "list_reports",
  description: "Reports and papers made before, newest first.",
  input: z.object({ kind: kindInput.optional(), subjectId: idInput.optional().describe("The sale, order, payment, customer or supplier it is about"), page: pageInput, pageSize: pageSizeInput }),
  minRole: "staff",
  async run(ctx, input) {
    const where = and(visible(ctx), input.kind ? eq(reports.kind, input.kind) : undefined, input.subjectId ? eq(reports.subjectId, input.subjectId) : undefined);
    const [{ total }] = (await ctx.tx.select({ total: count() }).from(reports).where(where)) as [{ total: number }];
    const rows = await ctx.tx
      .select({ id: reports.id, kind: reports.kind, title: reports.title, reference: reports.reference, revision: reports.revision, latest, from: reports.periodStart, to: reports.periodEnd, subject: sql<string | null>`"reports"."figures" -> 'parties' -> 0 ->> 'name'`, documentId: reports.documentId, madeAt: reports.createdAt, by: users.name, email: users.email })
      .from(reports)
      .leftJoin(users, eq(users.id, reports.createdBy))
      .where(where)
      .orderBy(desc(reports.createdAt), desc(reports.id))
      .limit(input.pageSize)
      .offset((input.page - 1) * input.pageSize);
    return { rows: rows.map(({ email, by, ...row }) => ({ ...row, by: by ?? email })), total, page: input.page, pageSize: input.pageSize };
  },
});

async function loadReport(ctx: TxCtx, id: string) {
  const [row] = await ctx.tx.select({ report: reports, name: users.name, email: users.email }).from(reports).leftJoin(users, eq(users.id, reports.createdBy)).where(and(eq(reports.id, id), visible(ctx)));
  if (!row) throw new AppError("not_found", "Report not found");
  const { report, name, email } = row;
  const request = report.request as unknown as Request;
  return { report, request, stamp: { reference: report.reference, revision: report.revision, generatedAt: report.createdAt, generatedBy: name ?? email ?? "Someone", timezone: ctx.business.timezone } };
}

export const getReport = defineQuery({
  name: "get_report",
  description: "One report exactly as it was made, whether the records have changed since, and its other revisions.",
  input: z.object({ reportId: idInput }),
  minRole: "staff",
  async run(ctx, input) {
    const { report, request, stamp } = await loadReport(ctx, input.reportId);
    let records: "same" | "changed" | "gone" = "same";
    try {
      if (hashOf(await make(ctx, report.kind as ReportKind, request.params, request.options)) !== report.contentHash) records = "changed";
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      records = "gone";
    }
    const revisions = await ctx.tx.select({ id: reports.id, revision: reports.revision, madeAt: reports.createdAt }).from(reports).where(eq(reports.reference, report.reference)).orderBy(desc(reports.revision));
    return { id: report.id, kind: report.kind as ReportKind, doc: report.figures, stamp, ...request, documentId: report.documentId, subjectId: report.subjectId, records, revisions };
  },
});

/** Everything needed to draw the files of one report. For the download routes. */
export async function savedReport(ctx: TxCtx, id: string): Promise<SavedReport & { kind: ReportKind; documentId: string | null; params: ReportParams }> {
  const { report, request, stamp } = await loadReport(ctx, id);
  return { doc: report.figures, stamp, options: request.options, logo: (await currentLogo(ctx))?.bytes ?? null, kind: report.kind as ReportKind, documentId: report.documentId, params: request.params };
}

/** Where the newest filed copy of an earlier revision is kept, so a store that keeps versions can put them together. */
export async function earlierCopy(ctx: TxCtx, { reference, revision }: { reference: string; revision: number }) {
  const [row] = await ctx.tx.select({ documentId: reports.documentId }).from(reports).where(and(eq(reports.reference, reference), lt(reports.revision, revision), isNotNull(reports.documentId), visible(ctx))).orderBy(desc(reports.revision)).limit(1);
  return row ? locateFile(ctx, row.documentId!) : undefined;
}

export const fileReport = defineCommand({
  name: "file_report",
  description: "Note where a report's copy was put in the vault.",
  input: z.object({ reportId: idInput, documentId: idInput }),
  minRole: "staff",
  copilot: false,
  internal: true,
  financial: false,
  async prepare(_ctx, input) {
    return { input, summary: "File a report", sensitive: null };
  },
  async run(ctx, { reportId, documentId }) {
    const { report } = await loadReport(ctx, reportId);
    const [filed] = await ctx.tx.update(reports).set({ documentId }).where(and(eq(reports.id, report.id), isNull(reports.documentId))).returning({ id: reports.id });
    if (!filed) throw new AppError("conflict", "It is already in your documents");
    return { result: { reportId, documentId }, audit: { action: "report.filed", entityType: "report", entityId: reportId, details: { documentId } } };
  },
});
