import type { Metadata } from "next";
import { dayLabel } from "@/components/charts/format";
import { OpenEntry } from "@/components/entry/open-entry";
import { type LedgerRow, LedgerTable } from "@/components/ledger-table";
import { FinanceTabs } from "@/components/section-tabs";
import { Page } from "@/components/shell/page";
import { Card, PageHeader } from "@/components/ui/card";
import { Figure } from "@/components/ui/figure";
import { Empty } from "@/components/ui/states";
import { Pager, UrlFilters, UrlPeriod } from "@/components/ui/url-filters";
import { today } from "@/core/context";
import type { Money } from "@/core/money";
import { runQuery } from "@/core/operations";
import { businessSummary } from "@/modules/insights";
import { listTransactions } from "@/modules/ledger";
import { pageOf } from "../../../filters";
import { managerCtx } from "../../../page-context";
import { firstWeekday, PERIODS, periodOf } from "../../../period";

export const metadata: Metadata = { title: "Expenses" };

export default async function ExpensesPage({ searchParams }: PageProps<"/finance/expenses">) {
  const ctx = await managerCtx();
  const params = await searchParams;
  const now = today(ctx.business.timezone);
  const period = periodOf(params, now, firstWeekday(ctx.business.country));
  const range = { from: period.from, to: period.to };
  const search = typeof params.q === "string" && params.q.trim() ? params.q.trim().slice(0, 100) : undefined;
  const [totals, found] = await Promise.all([
    runQuery(ctx, businessSummary, range) as unknown as Promise<{ expenses: Money }>,
    runQuery(ctx, listTransactions, { ...range, types: ["expense"], search, page: pageOf(params.page) }) as unknown as Promise<{ rows: LedgerRow[]; total: number; page: number; pageSize: number }>,
  ]);
  return (
    <Page>
      <PageHeader title="Finance" note="Running costs of the business. Goods you buy to sell are stock, and what you pay suppliers for them is not listed here.">
        <OpenEntry entry={{ kind: "expense" }} variant="primary" icon="plus">Add expense</OpenEntry>
      </PageHeader>
      <FinanceTabs current="expenses" />
      <UrlFilters search="Search expenses" count={period.key === "month" ? 0 : 1}>
        <UrlPeriod options={PERIODS} fallback="month" today={now} from={period.from} to={period.to} />
      </UrlFilters>
      <Card flush order={1}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-line px-4 py-4 sm:px-5">
          <span className="text-muted">All expenses, {dayLabel(period.from)} to {dayLabel(period.to)}</span>
          <Figure value={totals.expenses.display} className="text-xl sm:text-2xl" />
        </div>
        {found.rows.length === 0 ? <Empty icon="out" title={search ? "No expense matches" : "No expenses in this period"} action={!search && <OpenEntry entry={{ kind: "expense" }}>Add an expense</OpenEntry>} /> : <LedgerTable rows={found.rows} />}
        <Pager total={found.total} page={found.page} pageSize={found.pageSize} />
      </Card>
    </Page>
  );
}
