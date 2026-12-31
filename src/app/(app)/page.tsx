import Link from "next/link";
import type { ReactNode } from "react";
import { type ApprovalItem, ApprovalSlips } from "@/components/approval-slips";
import { CashFlow, type Day } from "@/components/charts/cash-flow";
import { Sparkline } from "@/components/charts/sparkline";
import { AskCard } from "@/components/copilot/ask-card";
import { OpenEntry } from "@/components/entry/open-entry";
import { Icon } from "@/components/icons";
import type { LowStock } from "@/components/shell/notifications";
import { Page } from "@/components/shell/page";
import { TillTape } from "@/components/till-tape";
import { GettingStarted } from "@/components/getting-started";
import { Card, PageHeader } from "@/components/ui/card";
import { Figure } from "@/components/ui/figure";
import { Empty } from "@/components/ui/states";
import { dayLabel } from "@/components/charts/format";
import { hasRole, today } from "@/core/context";
import type { Money } from "@/core/money";
import { runQuery } from "@/core/operations";
import { dailyBriefing } from "@/modules/briefing";
import { businessSummary, dailyTotals, listApprovals } from "@/modules/insights";
import { deepgramStatus } from "@/integrations/deepgram";
import { voicePermission } from "@/agent/voice";
import { BriefingPlayer } from "@/components/voice/briefing-player";
import { listCustomers } from "@/modules/customers";
import { listProducts } from "@/modules/inventory";
import { listExpenses } from "@/modules/expenses";
import { listSales } from "@/modules/sales";
import { openInvitations } from "@/auth/invitations";
import { requireIdentity } from "@/auth/session";
import { Invitations } from "@/components/onboarding/invitations";
import { pageCtx } from "../page-context";
import { changePercent, daysBefore, monthOf, sameDaysBefore } from "../period";

interface Summary {
  salesCount: number;
  revenue: Money;
  costOfGoods: Money;
  grossProfit: Money;
  expenses: Money;
  expensesByCategory: { category: string; total: Money }[];
  stockWrittenOff: Money;
  netProfit: Money;
  cashIn: Money;
  cashOut: Money;
  customersOweNow: Money;
}
interface Sale {
  id: string;
  number: number;
  date: string;
  customer: string | null;
  total: Money;
  owed: Money;
}

export default async function OverviewPage() {
  const ctx = await pageCtx();
  const isManager = hasRole(ctx.role, "manager");
  const now = today(ctx.business.timezone);
  const month = monthOf(undefined, now);
  const totals = (period: { from: string; to: string }) => runQuery(ctx, businessSummary, { from: period.from, to: period.to }) as Promise<Summary>;

  const briefingPromise = runQuery(ctx, dailyBriefing, {}) as Promise<{ text: string; low: number; debts: number; bills: number | null; waiting: number; sales: { revenue: { display: string }; salesCount: number } | null }>;
  const voiceOn = voicePermission(ctx.business) === "yes";
  const deepgram = voiceOn ? await deepgramStatus() : null;
  const briefingPlayable = voiceOn && deepgram?.state === "connected";
  const [briefing, summary, before, days, pending, lowStock, recent, owing, products, expenses, invitations] = await Promise.all([
    briefingPromise,
    isManager ? totals(month) : null,
    isManager ? totals(sameDaysBefore(month)) : null,
    isManager ? (runQuery(ctx, dailyTotals, { from: daysBefore(now, 89), to: now }) as Promise<(Day & { revenue: Money })[]>) : null,
    runQuery(ctx, listApprovals, { limit: 5 }) as Promise<ApprovalItem[]>,
    runQuery(ctx, listProducts, { lowStockOnly: true, limit: 5 }) as Promise<LowStock[]>,
    runQuery(ctx, listSales, { from: daysBefore(now, 60), to: now, limit: 6 }) as Promise<Sale[]>,
    runQuery(ctx, listCustomers, { owingOnly: true, limit: 4 }) as Promise<{ id: string; name: string; balance: Money }[]>,
    runQuery(ctx, listProducts, { limit: 1 }) as Promise<unknown[]>,
    isManager ? (runQuery(ctx, listExpenses, { from: daysBefore(now, 365), to: now, limit: 1 }) as Promise<unknown[]>) : null,
    // Someone who already has a business of their own can still be asked to join another.
    requireIdentity().then(openInvitations),
  ]);
  const checklist = {
    hasProduct: products.length > 0,
    hasSale: recent.length > 0,
    // Staff cannot see expenses, so they are never asked for one here.
    hasExpense: !expenses || expenses.length > 0,
  };
  // Every tile sizes its figure for the longest of the four, so they line up.
  const room = summary ? Math.max(...[summary.revenue, summary.cashIn, summary.cashOut, summary.customersOweNow].map((amount) => amount.display.length)) : 0;
  const lastDays = days?.slice(-14) ?? [];

  return (
    <Page>
      <PageHeader title={`${month.label} so far`} note={`${dayLabel(now, true)}. ${pending.length ? `${pending.length} ${pending.length === 1 ? "entry is" : "entries are"} waiting for a decision.` : "Nothing is waiting for a decision."}`}>
        {/* On a phone the + in the tab bar does this, within reach of a thumb. */}
        <span className="hidden gap-2 sm:flex">
          <OpenEntry entry={{ kind: "sale" }} variant="primary" icon="plus">Record sale</OpenEntry>
          <OpenEntry entry={{ kind: "expense" }}>Add expense</OpenEntry>
        </span>
      </PageHeader>

      <Invitations invitations={invitations} />

      <section className="mb-5 rounded-card border border-line bg-surface p-5 shadow-card">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h2 className="display text-xl">Daily briefing</h2>
          <BriefingPlayer canPlay={briefingPlayable} />
        </div>
        <p className="mt-2 text-pretty">{briefing.text}</p>
      </section>

      <GettingStarted status={checklist} />

      {summary && before && days && (
        <div className="grid gap-4 @2xl:grid-cols-2 @5xl:grid-cols-12">
          <div className="@5xl:col-span-4 @5xl:row-span-2">
            <TillTape
              heading={ctx.business.name}
              note={`${dayLabel(month.from)} to ${dayLabel(month.to)}`}
              lines={[
                { label: "Net sales", value: summary.revenue.display },
                { label: "cost of goods", value: summary.costOfGoods.display, less: true },
                { label: "Gross profit", value: summary.grossProfit.display, subtotal: true },
                ...(summary.expensesByCategory.length <= 6
                  ? summary.expensesByCategory.map(({ category, total }) => ({ label: category, value: total.display, less: true }))
                  : [{ label: "expenses", value: summary.expenses.display, less: true }]),
                ...(summary.stockWrittenOff.minor ? [{ label: "stock written off", value: summary.stockWrittenOff.display, less: true }] : []),
              ]}
              totalLabel="Estimated operating surplus"
              total={summary.netProfit.display}
              footer={`${summary.salesCount} ${summary.salesCount === 1 ? "sale" : "sales"}, added up from your records`}
            />
          </div>
          <div className="grid min-w-0 grid-cols-2 gap-3 @xl:gap-4 @5xl:col-span-8 @5xl:grid-cols-4">
            <Tile room={room} order={1} label="Sales" value={summary.revenue} change={changePercent(summary.revenue.minor, before.revenue.minor)} since={month.previous} chart={<Sparkline values={lastDays.map((day) => day.revenue.minor)} />} />
            <Tile room={room} order={2} label="Money in" value={summary.cashIn} change={changePercent(summary.cashIn.minor, before.cashIn.minor)} since={month.previous} chart={<Sparkline values={lastDays.map((day) => day.cashIn.minor)} />} />
            <Tile room={room} order={3} label="Money out" value={summary.cashOut} change={changePercent(summary.cashOut.minor, before.cashOut.minor)} since={month.previous} lowerIsBetter chart={<Sparkline tone="out" values={lastDays.map((day) => day.cashOut.minor)} />} />
            <Tile room={room} order={4} label="Customers owe" value={summary.customersOweNow} chart={<Link href="/customers?show=owing" className="inline-flex min-h-9 items-center gap-1 font-semibold text-brand hover:underline">See who <Icon name="right" className="size-4" /></Link>} />
          </div>
          <Card title="Cash flow" order={5} className="@2xl:col-span-2 @5xl:col-span-8">
            <CashFlow days={days} currency={ctx.business.currency} />
          </Card>
        </div>
      )}

      <div className="mt-4 grid items-start gap-4 @2xl:grid-cols-12">
        <div className="grid min-w-0 gap-4 @2xl:col-span-7">
          {pending.length > 0 && (
            <Card title="Waiting for a decision" order={6}>
              <ApprovalSlips items={pending} isOwner={ctx.role === "owner"} />
            </Card>
          )}
          <Card title="Latest sales" order={7} flush action={<Link href="/transactions?type=sale" className="font-semibold text-brand hover:underline">See all</Link>}>
            {recent.length === 0 ? (
              <Empty icon="transactions" title="No sales yet" action={<OpenEntry entry={{ kind: "sale" }} variant="primary">Record the first sale</OpenEntry>}>
                Each sale updates stock, balances and profit together.
              </Empty>
            ) : (
              <ul className="divide-y divide-line pb-1">
                {recent.map((sale) => (
                  <li key={sale.id}>
                    <Link href={`/transactions/sales/${sale.id}`} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-page sm:px-5">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand"><Icon name="transactions" className="size-[1.15rem]" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{sale.customer ?? "Walk-in"}</span>
                      <span className="block text-sm text-muted">Sale {sale.number}, {dayLabel(sale.date)}</span>
                    </span>
                    <span className="shrink-0 text-right"><span className="figures block">{sale.total.display}</span>{sale.owed.minor > 0 && <span className="text-sm text-warn">{sale.owed.display} owing</span>}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
        <div className="grid min-w-0 gap-4 @2xl:col-span-5">
          <AskCard />
          <Card title="Running low" order={8} action={<Link href="/inventory?show=low" className="font-semibold text-brand hover:underline">Inventory</Link>}>
            {lowStock.length === 0 ? (
              <p className="text-muted">Every product is above its reorder level.</p>
            ) : (
              <ul className="space-y-3">
                {lowStock.map((item) => (
                  <li key={item.id} className="flex items-baseline justify-between gap-4">
                    <Link href={`/inventory/${item.id}`} className="min-w-0 font-medium break-words hover:text-brand hover:underline">{item.name}</Link>
                    <span className="shrink-0 text-right">
                      <span className="font-semibold text-warn">{item.onHand} {item.unit} left</span>
                      <span className="block text-sm text-muted">reorder at {item.reorderLevel}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {owing.length > 0 && (
            <Card title="Owed to you" order={9} action={<Link href="/customers?show=owing" className="font-semibold text-brand hover:underline">Customers</Link>}>
              <ul className="space-y-3">
                {owing.map((customer) => (
                  <li key={customer.id} className="flex items-center justify-between gap-4">
                    <span className="min-w-0 truncate font-medium">{customer.name}</span>
                    <span className="figures shrink-0">{customer.balance.display}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </Page>
  );
}

function Tile({ label, value, change = null, since, lowerIsBetter = false, chart, order, room }: {
  label: string;
  value: Money;
  change?: number | null;
  since?: string;
  lowerIsBetter?: boolean;
  chart: ReactNode;
  order: number;
  room: number;
}) {
  const good = change !== null && (lowerIsBetter ? change <= 0 : change >= 0);
  return (
    <Card order={order} className="transition-[border-color,box-shadow] duration-200 hover:border-line-strong/60 flex flex-col [&>div]:@container [&>div]:flex [&>div]:flex-1 [&>div]:flex-col [&>div]:p-3.5! sm:[&>div]:p-4!">
      <h2 className="text-sm text-muted">{label}</h2>
      <Figure fit={1.375} room={room} value={value.display} className="mt-0.5" />
      <p className="mt-0.5 min-h-[1.125rem] text-xs text-muted">
        {change !== null && since && (
          <>
            <span className={`font-semibold ${good ? "text-ok" : "text-danger"}`}>{change > 0 ? "+" : change < 0 ? "−" : ""}{Math.abs(change)}%</span> on {new Intl.DateTimeFormat("en", { month: "short", timeZone: "UTC" }).format(new Date(`${since}-01`))}
          </>
        )}
      </p>
      <div className="mt-auto pt-2">{chart}</div>
    </Card>
  );
}
