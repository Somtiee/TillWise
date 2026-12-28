import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { type Quick, ReportBuilder } from "@/components/reports/builder";
import { Page } from "@/components/shell/page";
import { PageHeader } from "@/components/ui/card";
import { Back } from "@/components/ui/facts";
import { hasRole, today } from "@/core/context";
import { REPORT_KINDS, type ReportParams, reportSpec } from "@/reports/catalogue";
import { pageCtx } from "../../../page-context";
import { daysBefore, firstWeekday, monthOf, periodOf } from "../../../period";

export const metadata: Metadata = { title: "New report" };

const IDS = ["customerId", "supplierId", "saleId", "paymentId", "orderId", "draftId"] as const;

export default async function NewReportPage({ searchParams }: PageProps<"/reports/new">) {
  const ctx = await pageCtx();
  const asked = await searchParams;
  const kind = REPORT_KINDS.find((name) => name === asked.kind);
  if (!kind) notFound();
  const spec = reportSpec(kind);
  if (!spec.staff && !hasRole(ctx.role, "manager")) notFound();
  const now = today(ctx.business.timezone);
  const weekStart = firstWeekday(ctx.business.country);
  const period = (name: string) => { const { from, to } = periodOf({ period: name }, now, weekStart); return { from, to }; };
  const week = period("week");
  const quick: Quick[] = [
    { value: "week", label: "This week", ...week },
    { value: "last-week", label: "Last week", from: daysBefore(week.from, 7), to: daysBefore(week.from, 1) },
    { value: "month", label: "This month", ...period("month") },
    { value: "last-month", label: monthOf(monthOf(undefined, now).previous, now).label, ...period("last-month") },
    { value: "last-30", label: "Last 30 days", from: daysBefore(now, 29), to: now },
    { value: "last-90", label: "Last 90 days", from: daysBefore(now, 89), to: now },
    { value: "year", label: "This year", from: `${now.slice(0, 4)}-01-01`, to: now },
  ];
  const id = z.uuid();
  const start: ReportParams = {
    ...(spec.needs.includes("period") && period(kind === "weekly_sales" ? "week" : "month")),
    ...(spec.needs.includes("day") && { from: now, to: now }),
    ...Object.fromEntries(IDS.filter((name) => id.safeParse(asked[name]).success).map((name) => [name, asked[name]])),
    ...(typeof asked.quotations === "string" && { quotationIds: asked.quotations.split(",").filter((value) => id.safeParse(value).success).slice(0, 6) }),
  };
  return (
    <Page>
      <Back href="/reports">Reports</Back>
      <PageHeader title={spec.title} note={spec.about} />
      <ReportBuilder key={kind} kind={kind} start={start} quick={quick} logoUrl={ctx.business.logoUrl} />
    </Page>
  );
}
