import type { Metadata } from "next";
import Link from "next/link";
import { dayLabel } from "@/components/charts/format";
import { OpenEntry } from "@/components/entry/open-entry";
import { Icon } from "@/components/icons";
import { Page } from "@/components/shell/page";
import { Card, PageHeader } from "@/components/ui/card";
import { Figure } from "@/components/ui/figure";
import { SegmentedLinks } from "@/components/ui/segmented";
import { Chip, Empty } from "@/components/ui/states";
import { DataTable } from "@/components/ui/table";
import { hasRole, today } from "@/core/context";
import type { Money } from "@/core/money";
import { runQuery } from "@/core/operations";
import { listExpenses } from "@/modules/expenses";
import { businessSummary } from "@/modules/insights";
import { listSales } from "@/modules/sales";
import { pageCtx } from "../../page-context";
import { monthOf } from "../../period";

export const metadata: Metadata = { title: "Transactions" };

interface Sale { id: string; number: number; date: string; customer: string | null; total: Money; status: "posted" | "voided" }
interface Expense { id: string; date: string; category: string; description: string; amount: Money }
interface Totals { salesCount: number; revenue: Money; expenses: Money }

const LIMIT = 100;
const words = (value: string) => value.replaceAll("_", " ");

export default async function TransactionsPage({ searchParams }: PageProps<"/transactions">) {
  const ctx = await pageCtx();
  const isManager = hasRole(ctx.role, "manager");
  const params = await searchParams;
  const month = monthOf(typeof params.month === "string" ? params.month : undefined, today(ctx.business.timezone));
  const view = params.view === "expenses" && isManager ? "expenses" : "sales";
  const period = { from: month.from, to: month.to };
  const href = (next: { view?: string; month?: string }) => `/transactions?${new URLSearchParams({ view, month: month.key, ...next })}`;

  const [totals, sales, expenses] = await Promise.all([
    isManager ? (runQuery(ctx, businessSummary, period) as Promise<Totals>) : null,
    view === "sales" ? (runQuery(ctx, listSales, { ...period, includeVoided: true, limit: LIMIT }) as Promise<Sale[]>) : [],
    view === "expenses" ? (runQuery(ctx, listExpenses, { ...period, limit: LIMIT }) as Promise<Expense[]>) : [],
  ]);
  const count = view === "sales" ? sales.length : expenses.length;

  return (
    <Page>
      <PageHeader title="Transactions" note="Every sale and expense. A mistake is voided and recorded again, so the history stays complete.">
        <OpenEntry entry={{ kind: "sale" }} variant="primary" icon="plus">Record sale</OpenEntry>
        <OpenEntry entry={{ kind: "expense" }}>Add expense</OpenEntry>
      </PageHeader>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        {isManager && (
          <SegmentedLinks
            label="Kind"
            className="w-full sm:w-64"
            options={[
              { href: href({ view: "sales" }), label: "Sales", current: view === "sales" },
              { href: href({ view: "expenses" }), label: "Expenses", current: view === "expenses" },
            ]}
          />
        )}
        <nav aria-label="Month" className="flex w-full items-center justify-between gap-1 sm:w-auto">
          <Link href={href({ month: month.previous })} aria-label="Previous month" className="press flex size-11 items-center justify-center rounded-control text-muted hover:bg-sunken hover:text-ink"><Icon name="right" className="size-5 rotate-180" /></Link>
          <span className="min-w-32 text-center font-semibold">{month.label}</span>
          {month.next ? (
            <Link href={href({ month: month.next })} aria-label="Next month" className="press flex size-11 items-center justify-center rounded-control text-muted hover:bg-sunken hover:text-ink"><Icon name="right" /></Link>
          ) : (
            <span aria-hidden className="flex size-11 items-center justify-center text-line-strong opacity-50"><Icon name="right" /></span>
          )}
        </nav>
      </div>
      <Card flush order={1} key={`${view}${month.key}`}>
        {totals && (
          <div className="flex items-baseline justify-between gap-4 border-b border-line px-4 py-4 sm:px-5">
            <span className="text-muted">{view === "sales" ? `Sales in ${month.label}` : `Expenses in ${month.label}`}</span>
            <Figure value={(view === "sales" ? totals.revenue : totals.expenses).display} className="text-xl sm:text-2xl" />
          </div>
        )}
        {count === 0 ? (
          <Empty
            icon={view === "sales" ? "transactions" : "out"}
            title={`No ${view} in ${month.label}`}
            action={<OpenEntry entry={{ kind: view === "sales" ? "sale" : "expense" }}>{view === "sales" ? "Record a sale" : "Add an expense"}</OpenEntry>}
          />
        ) : view === "sales" ? (
          <DataTable
            label="Sales"
            rows={sales}
            columns={[
              { header: "Sale", cell: (row) => <span className="tabular-nums">{row.number}</span> },
              { header: "Date", cell: (row) => dayLabel(row.date, true) },
              { header: "Customer", cell: (row) => <span className="font-medium">{row.customer ?? "Walk-in"}</span> },
              { header: "Status", cell: (row) => (row.status === "voided" ? <Chip tone="danger">Voided</Chip> : <Chip tone="ok" icon="check">Recorded</Chip>) },
              { header: "Total", align: "right", cell: (row) => <span className={row.status === "voided" ? "text-muted line-through" : "font-semibold"}>{row.total.display}</span> },
            ]}
            mobile={(row) => (
              <div className="flex items-center gap-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{row.customer ?? "Walk-in"}</span>
                  <span className="block text-sm text-muted">Sale {row.number}, {dayLabel(row.date)}</span>
                </span>
                <span className="shrink-0 text-right">
                  <span className={`figures block ${row.status === "voided" ? "text-muted line-through" : ""}`}>{row.total.display}</span>
                  {row.status === "voided" && <span className="text-sm text-danger">Voided</span>}
                </span>
              </div>
            )}
          />
        ) : (
          <DataTable
            label="Expenses"
            rows={expenses}
            columns={[
              { header: "Date", cell: (row) => dayLabel(row.date, true) },
              { header: "Description", cell: (row) => <span className="font-medium">{row.description}</span> },
              { header: "Category", cell: (row) => <span className="capitalize">{words(row.category)}</span> },
              { header: "Amount", align: "right", cell: (row) => <span className="font-semibold">{row.amount.display}</span> },
            ]}
            mobile={(row) => (
              <div className="flex items-center gap-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{row.description}</span>
                  <span className="block text-sm text-muted first-letter:uppercase">{words(row.category)}, {dayLabel(row.date)}</span>
                </span>
                <span className="figures shrink-0">{row.amount.display}</span>
              </div>
            )}
          />
        )}
        {count === LIMIT && <p className="border-t border-line px-5 py-3 text-sm text-muted">Showing the latest {LIMIT}. The total above covers the whole month.</p>}
      </Card>
    </Page>
  );
}
