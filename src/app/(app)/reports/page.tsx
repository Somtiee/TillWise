import type { Metadata } from "next";
import Link from "next/link";
import { type MadeReport, ReportHistory } from "@/components/reports/history";
import { Icon, type IconName } from "@/components/icons";
import { Page } from "@/components/shell/page";
import { Card, PageHeader } from "@/components/ui/card";
import { Empty } from "@/components/ui/states";
import { Pager, UrlFilters, UrlSelect } from "@/components/ui/url-filters";
import { hasRole } from "@/core/context";
import { runQuery } from "@/core/operations";
import { listReports } from "@/modules/reports";
import { REPORT_GROUPS, REPORT_KINDS, type ReportGroup, type ReportKind, REPORTS, reportSpec } from "@/reports/catalogue";
import { pageOf } from "../../filters";
import { pageCtx } from "../../page-context";

export const metadata: Metadata = { title: "Reports" };

const ICONS: Record<ReportGroup, IconName> = { Financial: "chart", Inventory: "inventory", Customers: "customers", Suppliers: "suppliers", Papers: "receipt" };

export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  const ctx = await pageCtx();
  const params = await searchParams;
  const isManager = hasRole(ctx.role, "manager");
  const kind = REPORT_KINDS.find((name) => name === params.kind);
  const made = (await runQuery(ctx, listReports, { kind, page: pageOf(params.page), pageSize: 15 })) as unknown as { rows: MadeReport[]; total: number; page: number; pageSize: number };
  return (
    <Page>
      <PageHeader title="Reports" note="Made from your records, with a number and a date. Download them as PDF, Excel or CSV." />
      {isManager && (
        <div className="mb-6 gap-4 *:mb-4 *:break-inside-avoid @3xl:columns-2">
          {REPORT_GROUPS.map((group, index) => (
            <Card key={group} title={<span className="flex items-center gap-2.5"><Icon name={ICONS[group]} className="size-5 text-brand" />{group}</span>} flush order={index}>
              <ul className="divide-y divide-line">
                {REPORT_KINDS.filter((name) => reportSpec(name).group === group).map((name: ReportKind) => (
                  <li key={name}>
                    <Link href={`/reports/new?kind=${name}`} className="group flex items-center gap-3 px-4 py-3 hover:bg-page sm:px-5">
                      <span className="min-w-0 flex-1"><span className="block font-medium group-hover:text-brand">{REPORTS[name].title}</span><span className="block text-sm text-pretty text-muted">{REPORTS[name].about}</span></span>
                      <Icon name="right" className="size-4 text-muted transition-transform group-hover:translate-x-0.5" />
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
      <h2 className="mb-3 text-lg font-semibold">Made before</h2>
      {(made.total > 0 || kind) && <UrlFilters always count={kind ? 1 : 0}><UrlSelect name="kind" label="Show" options={[{ value: "", label: "Everything" }, ...REPORT_KINDS.filter((name) => isManager || reportSpec(name).staff).map((name) => ({ value: name, label: REPORTS[name].title }))]} /></UrlFilters>}
      <Card flush order={4} className="@container">
        {made.rows.length === 0 ? <Empty icon="reports" title={kind ? "None of these yet" : "Nothing made yet"}>{isManager ? "Choose a report above. Invoices, receipts and orders are made from the page of the sale, payment or order." : "Invoices and receipts are made from the page of the sale or payment."}</Empty> : <ReportHistory key={made.page} rows={made.rows} />}
        <Pager total={made.total} page={made.page} pageSize={made.pageSize} />
      </Card>
    </Page>
  );
}
