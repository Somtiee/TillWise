import type { Metadata } from "next";
import { Icon } from "@/components/icons";
import { Page } from "@/components/shell/page";
import { ButtonLink } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/card";
import { SampleFrame } from "@/components/ui/states";
import { sampleReports } from "@/sample/data";

export const metadata: Metadata = { title: "Reports" };

export default function ReportsPage() {
  return (
    <Page>
      <PageHeader title="Reports" note="Statements and summaries to print, send or file. Live totals are already on the overview.">
        <ButtonLink href="/">See live totals</ButtonLink>
      </PageHeader>
      <SampleFrame module="generated reports">
        <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
          {sampleReports.map((report) => (
            <li key={report.id} className="flex items-center gap-4 px-4 py-4 sm:px-5">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-control bg-brand-soft text-brand"><Icon name="reports" /></span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{report.name}</span>
                <span className="block text-sm text-muted">{report.covers}</span>
              </span>
              <span className="shrink-0 text-sm text-muted">Made {report.made}</span>
            </li>
          ))}
        </ul>
      </SampleFrame>
    </Page>
  );
}
