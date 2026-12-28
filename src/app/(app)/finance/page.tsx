import type { Metadata } from "next";
import Link from "next/link";
import { CashFlow, type Day } from "@/components/charts/cash-flow";
import { dayLabel } from "@/components/charts/format";
import { OpenEntry } from "@/components/entry/open-entry";
import { FinanceTabs } from "@/components/section-tabs";
import { Page } from "@/components/shell/page";
import { TillTape } from "@/components/till-tape";
import { Card, PageHeader } from "@/components/ui/card";
import { Facts } from "@/components/ui/facts";
import { Figure } from "@/components/ui/figure";
import { UrlFilters, UrlPeriod } from "@/components/ui/url-filters";
import { today } from "@/core/context";
import type { Money } from "@/core/money";
import { runQuery } from "@/core/operations";
import { businessSummary, dailyTotals } from "@/modules/insights";
import { managerCtx } from "../../page-context";
import { firstWeekday, PERIODS, periodOf } from "../../period";

export const metadata: Metadata = { title: "Finance" };

const MAX_CHART_DAYS = 92;

type Totals = Record<
  | "grossSales" | "discounts" | "returns" | "revenue" | "taxCollected" | "costOfGoods" | "grossProfit" | "expenses" | "stockWrittenOff" | "netProfit" | "stockCountCorrections"
  | "cashIn" | "cashOut" | "refundsPaid" | "suppliersPaid" | "netCash" | "customersOweNow" | "suppliersOwedNow" | "stockValueNow" | "cashHeldNow",
  Money
> & { salesCount: number; expensesByCategory: { category: string; total: Money }[] };

export default async function FinancePage({ searchParams }: PageProps<"/finance">) {
  const ctx = await managerCtx();
  const now = today(ctx.business.timezone);
  const period = periodOf(await searchParams, now, firstWeekday(ctx.business.country));
  const range = { from: period.from, to: period.to };
  const length = (Date.parse(period.to) - Date.parse(period.from)) / 86_400_000 + 1;
  const [totals, days] = await Promise.all([
    runQuery(ctx, businessSummary, range) as unknown as Promise<Totals>,
    length > 1 && length <= MAX_CHART_DAYS ? (runQuery(ctx, dailyTotals, range) as Promise<Day[]>) : null,
  ]);
  const less = (label: string, amount: Money) => (amount.minor ? [{ label, value: amount.display, less: true }] : []);
  const dates = period.from === period.to ? dayLabel(period.from, true) : `${dayLabel(period.from)} to ${dayLabel(period.to)}`;
  const top = Math.max(...totals.expensesByCategory.map((row) => row.total.minor), 1);
  const position = [
    { label: "Recorded in your accounts", value: totals.cashHeldNow, href: "/finance/accounts" },
    { label: "Customers owe you", value: totals.customersOweNow, href: "/customers?show=owing" },
    { label: "You owe suppliers", value: totals.suppliersOwedNow, href: "/suppliers" },
    { label: "Stock at cost", value: totals.stockValueNow, href: "/inventory?sort=value" },
  ];

  return (
    <Page>
      <PageHeader title="Finance" note={`${period.label}: ${dates}. Added up from your records each time you open this page.`}>
        <OpenEntry entry={{ kind: "expense" }} variant="primary" icon="plus">Add expense</OpenEntry>
        <OpenEntry entry={{ kind: "transfer" }} icon="switch">Move money</OpenEntry>
      </PageHeader>
      <FinanceTabs current="overview" />
      <UrlFilters always count={period.key === "month" ? 0 : 1}>
        <UrlPeriod options={PERIODS} fallback="month" today={now} from={period.from} to={period.to} />
      </UrlFilters>
      <div key={`${period.from}${period.to}`} className="grid items-start gap-4 @3xl:grid-cols-12">
        <div className="@3xl:col-span-6 @5xl:col-span-5">
          <TillTape
            heading="Profit"
            note={dates}
            lines={[
              { label: "Gross sales", value: totals.grossSales.display },
              ...less("discounts", totals.discounts),
              ...less("goods returned", totals.returns),
              { label: "Net sales", value: totals.revenue.display, subtotal: true },
              { label: "cost of goods sold", value: totals.costOfGoods.display, less: true },
              { label: "Gross profit", value: totals.grossProfit.display, subtotal: true },
              ...less("operating expenses", totals.expenses),
              ...less("stock written off", totals.stockWrittenOff),
            ]}
            totalLabel="Estimated operating surplus"
            total={totals.netProfit.display}
            footer={`${totals.salesCount} ${totals.salesCount === 1 ? "sale" : "sales"}. Before tax on profit, loans and wear on equipment.`}
          />
          {(totals.taxCollected.minor !== 0 || totals.stockCountCorrections.minor !== 0) && (
            <div className="mt-3 space-y-1 px-1 text-sm text-muted">
              {totals.taxCollected.minor !== 0 && <p>{totals.taxCollected.display} of tax was collected on these sales. It is not part of your sales or profit.</p>}
              {totals.stockCountCorrections.minor !== 0 && <p>Stock counts changed the shelf by {totals.stockCountCorrections.display} at cost. That is shown here and left out of the surplus.</p>}
            </div>
          )}
        </div>
        <div className="grid min-w-0 gap-4 @3xl:col-span-6 @5xl:col-span-7">
          <Card title="Cash that moved" order={1}>
            <div className="@container grid grid-cols-2 gap-4">
              <div><p className="flex items-center gap-2 text-sm text-muted"><span aria-hidden className="size-2.5 rounded-[3px] bg-in" />Money in</p><Figure fit={1.625} room={totals.cashIn.display.length * 2} value={totals.cashIn.display} /></div>
              <div><p className="flex items-center gap-2 text-sm text-muted"><span aria-hidden className="size-2.5 rounded-[3px] bg-out" />Money out</p><Figure fit={1.625} room={totals.cashOut.display.length * 2} value={totals.cashOut.display} /></div>
            </div>
            <div className="mt-4 border-t border-line pt-3">
              <Facts
                rows={[
                  { label: "Expenses paid", value: totals.expenses.display },
                  { label: "Paid to suppliers", value: totals.suppliersPaid.display },
                  { label: "Refunded to customers", value: totals.refundsPaid.display },
                  { label: "Net change in cash", value: totals.netCash.display },
                ]}
              />
            </div>
            <p className="mt-3 text-sm text-muted">Cash and profit differ on purpose. A sale on credit is profit before it is cash, and moving money between your own accounts is neither.</p>
          </Card>
          <Card title="Where you stand now" order={2}>
            <Facts rows={position.map((row) => ({ label: row.label, value: row.value.display, href: row.href }))} />
          </Card>
        </div>
        {days && (
          <Card title="Money in and out by day" order={3} className="@3xl:col-span-12 @5xl:col-span-7">
            <CashFlow days={days} currency={ctx.business.currency} period={period.label.toLowerCase()} />
          </Card>
        )}
        <Card title="Expenses by category" order={4} className={`@3xl:col-span-12 ${days ? "@5xl:col-span-5" : ""}`} action={<Link href="/finance/expenses" className="font-semibold text-brand hover:underline">See expenses</Link>}>
          {totals.expensesByCategory.length === 0 ? (
            <p className="text-muted">No expenses in this period.</p>
          ) : (
            <ul className="space-y-3.5">
              {totals.expensesByCategory.map((row) => (
                <li key={row.category}>
                  <p className="flex items-baseline justify-between gap-4"><span className="min-w-0 truncate">{row.category}</span><span className="shrink-0 font-semibold tabular-nums">{row.total.display}</span></p>
                  <div aria-hidden className="mt-1.5 h-2"><div className="grow-x h-full rounded-r-[4px] bg-out" style={{ width: `${Math.max((row.total.minor / top) * 100, 0.5)}%` }} /></div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </Page>
  );
}
