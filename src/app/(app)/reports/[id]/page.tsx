import type { Metadata } from "next";
import Link from "next/link";
import { When } from "@/components/documents/parts";
import { Notice } from "@/components/entry/parts";
import { Icon } from "@/components/icons";
import { KeepReport } from "@/components/reports/keep";
import { MakePaper } from "@/components/reports/make-paper";
import { ReportSheet } from "@/components/reports/sheet";
import { Page } from "@/components/shell/page";
import { ButtonLink } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { Back } from "@/components/ui/facts";
import { Chip } from "@/components/ui/states";
import { getReport } from "@/modules/reports";
import { isPaper, isSnapshot, type ReportKind, type ReportOptions, type ReportParams } from "@/reports/catalogue";
import type { ReportDoc, ReportStamp } from "@/reports/doc";
import { storageStatus } from "@/storage";
import { pageCtx } from "../../../page-context";
import { readOr404 } from "../../../page-query";

export const metadata: Metadata = { title: "Report" };

interface Saved { id: string; kind: ReportKind; doc: ReportDoc; stamp: ReportStamp; params: ReportParams; options: ReportOptions; documentId: string | null; records: "same" | "changed" | "gone"; revisions: { id: string; revision: number; madeAt: Date }[] }

export default async function ReportPage({ params }: PageProps<"/reports/[id]">) {
  const ctx = await pageCtx();
  const report = await readOr404<Saved>(ctx, getReport, { reportId: (await params).id });
  const { doc, stamp, revisions } = report;
  const newest = revisions[0]!;
  const old = newest.id !== report.id;
  const subject = report.params.saleId ? { href: `/transactions/sales/${report.params.saleId}`, label: "Open the sale" } : report.params.orderId ? { href: `/suppliers/orders/${report.params.orderId}`, label: "Open the order" } : report.params.paymentId ? { href: `/transactions/payment/${report.params.paymentId}`, label: "Open the payment" } : null;
  const paper = isPaper(report.kind);
  return (
    <Page>
      <Back href="/reports">Reports</Back>
      <PageHeader title={`${doc.title} ${stamp.reference}`} note={<>Made <When at={stamp.generatedAt} /> by {stamp.generatedBy}. This copy never changes.</>}>
        {report.documentId ? <ButtonLink href={`/documents/${report.documentId}`} icon="documents">In your documents</ButtonLink> : storageStatus().ready && <KeepReport reportId={report.id} />}
        {(["csv", "xlsx", "pdf"] as const).map((format) => (
          <a key={format} href={`/api/reports/${report.id}/${format}`} download className={`press inline-flex h-11 items-center gap-2 rounded-control px-4 font-semibold ${format === "pdf" ? "bg-brand text-on-brand hover:bg-brand-hover" : "border border-line bg-raised hover:border-line-strong"}`}>
            <Icon name="upload" className="size-[1.15em] rotate-180" />{{ pdf: "PDF", xlsx: "Excel", csv: "CSV" }[format]}
          </a>
        ))}
      </PageHeader>
      <div className="mb-4 space-y-3">
        {old && <Notice>There is a newer copy: <Link href={`/reports/${newest.id}`} className="font-semibold underline">revision {newest.revision}</Link>.</Notice>}
        {!old && report.records === "changed" && (
          <Notice>
            <span className="flex flex-wrap items-center justify-between gap-3">
              <span>Your records have changed since this was made, so {paper ? "the record now says something different" : "making it again would give other figures"}.</span>
              <MakePaper kind={report.kind} params={report.params} options={report.options}>{isSnapshot(report.kind) ? "Make a new one" : `Make revision ${stamp.revision + 1}`}</MakePaper>
            </span>
          </Notice>
        )}
        {!old && report.records === "gone" && <Notice>What this was made from is not there any more, or was changed so that it cannot be made again. This copy stays.</Notice>}
      </div>
      <div className="grid items-start gap-4 @4xl:grid-cols-[minmax(0,1fr)_17rem]">
        <ReportSheet doc={doc} stamp={stamp} options={report.options} logoUrl={ctx.business.logoUrl} />
        <div className="grid gap-4">
          <Card title="Copies" order={1}>
            <ul className="space-y-1">
              {revisions.map((item) => (
                <li key={item.id}>
                  <Link href={`/reports/${item.id}`} aria-current={item.id === report.id ? "page" : undefined} className={`flex items-center justify-between gap-2 rounded-control px-2 py-1.5 ${item.id === report.id ? "bg-brand-soft font-semibold text-brand" : "hover:bg-sunken"}`}>
                    <span>Revision {item.revision}<span className="block text-sm font-normal text-muted"><When at={item.madeAt} /></span></span>
                    {item.id === newest.id && <Chip tone={report.records === "same" || old ? "ok" : "warn"}>Latest</Chip>}
                  </Link>
                </li>
              ))}
            </ul>
            {subject && <ButtonLink href={subject.href} size="sm" className="mt-3 w-full">{subject.label}</ButtonLink>}
          </Card>
        </div>
      </div>
    </Page>
  );
}
