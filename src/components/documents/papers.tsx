import Link from "next/link";
import { OpenEntry } from "@/components/entry/open-entry";
import { MakePaper } from "@/components/reports/make-paper";
import type { Entry } from "@/components/shell/ui-state";
import { Card } from "@/components/ui/card";
import { type Ctx, hasRole } from "@/core/context";
import { runQuery } from "@/core/operations";
import type { LinkType } from "@/documents/categories";
import { listDocuments } from "@/modules/documents";
import { listReports } from "@/modules/reports";
import { type ReportKind, type ReportParams, reportSpec } from "@/reports/catalogue";
import { FileMark, StatusChip } from "./parts";
import type { VaultRow } from "./vault";

interface Made { id: string; kind: string; title: string; reference: string; revision: number; latest: boolean; madeAt: Date }

/** A record's papers: files attached to it, and the ones made from it. */
export async function Papers({ ctx, record, party, make = [], upload, order }: {
  ctx: Ctx;
  record?: { type: LinkType; id: string; label: string };
  party?: { customerId?: string; supplierId?: string };
  /** What can be made from this record. */
  make?: { kind: ReportKind; label: string; params: ReportParams }[];
  upload?: Omit<Extract<Entry, { kind: "upload" }>, "kind">;
  order?: number;
}) {
  const subjectId = record?.id ?? party?.customerId ?? party?.supplierId;
  const [files, papers] = await Promise.all([
    runQuery(ctx, listDocuments, { ...(record ? { record: { type: record.type, id: record.id } } : party), origin: record ? undefined : "uploaded", pageSize: 6 }) as unknown as Promise<{ rows: VaultRow[]; total: number }>,
    make.length || party ? (runQuery(ctx, listReports, { subjectId, pageSize: 20 }) as unknown as Promise<{ rows: Made[] }>) : { rows: [] as Made[] },
  ]);
  const attached = files.rows.filter((file) => file.origin === "uploaded");
  const latest = papers.rows.filter((paper) => paper.latest).slice(0, 5);
  const allowed = make.filter((item) => hasRole(ctx.role, "manager") || reportSpec(item.kind).staff);
  return (
    <Card title="Papers" order={order} action={<OpenEntry size="sm" icon="upload" entry={{ kind: "upload", ...upload, ...(record && { link: record }) }}>Add file</OpenEntry>} className="print:hidden">
      {allowed.length > 0 && <div className="mb-3 flex flex-wrap gap-2">{allowed.map((item) => <MakePaper key={item.kind} kind={item.kind} params={item.params}>{item.label}</MakePaper>)}</div>}
      {latest.length + attached.length === 0 && <p className="text-muted">None yet. Add the paper copy, a photo or a scan.</p>}
      <ul className="divide-y divide-line">
        {latest.map((paper) => (
          <li key={paper.id} className="py-2 first:pt-0 last:pb-0">
            <Link href={`/reports/${paper.id}`} className="flex items-center gap-3 hover:text-brand">
              <FileMark mimeType="application/pdf" />
              <span className="min-w-0"><span className="block truncate font-medium">{paper.title} {paper.reference}</span><span className="block text-sm text-muted">Made here{paper.revision > 1 && `, revision ${paper.revision}`}</span></span>
            </Link>
          </li>
        ))}
        {attached.map((file) => (
          <li key={file.id} className="py-2 first:pt-0 last:pb-0">
            <Link href={`/documents/${file.id}`} className="flex items-center gap-3 hover:text-brand">
              <FileMark mimeType={file.mimeType} />
              <span className="min-w-0 flex-1"><span className="block truncate font-medium">{file.title}</span><span className="block truncate text-sm text-muted">{file.categoryName}</span></span>
              {file.status === "awaiting_review" && <StatusChip status={file.status} />}
            </Link>
          </li>
        ))}
      </ul>
      {files.total > files.rows.length && party && <Link href={`/documents?${party.customerId ? `customer=${party.customerId}` : `supplier=${party.supplierId}`}`} className="mt-3 inline-block font-semibold text-brand hover:underline">See all {files.total}</Link>}
    </Card>
  );
}
