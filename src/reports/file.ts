import type { ReportFormat, ReportOptions } from "./catalogue";
import type { ReportDoc, ReportStamp } from "./doc";
import { fileStem } from "./format";
import { reportPdf } from "./pdf";
import { reportCsv, reportXlsx } from "./sheet";

export interface SavedReport {
  doc: ReportDoc;
  stamp: ReportStamp;
  options: ReportOptions;
  logo: Buffer | null;
}

const TYPES: Record<ReportFormat, string> = {
  pdf: "application/pdf",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv; charset=utf-8",
};

export async function reportFile({ doc, stamp, options, logo }: SavedReport, format: ReportFormat): Promise<{ name: string; mimeType: string; bytes: Buffer }> {
  const bytes = format === "pdf" ? await reportPdf(doc, stamp, options, logo) : format === "xlsx" ? await reportXlsx(doc, stamp, options) : Buffer.from(reportCsv(doc, stamp));
  return { name: `${fileStem(doc, stamp.reference, stamp.revision)}.${format}`, mimeType: TYPES[format], bytes };
}
