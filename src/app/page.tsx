import { ApprovalList, type ApprovalItem } from "@/components/approval-list";
import { Panel, Shell } from "@/components/shell";
import { hasRole, today } from "@/core/context";
import type { Money } from "@/core/money";
import { runQuery } from "@/core/operations";
import { businessSummary, listApprovals } from "@/modules/insights";
import { listProducts } from "@/modules/inventory";
import { listSales } from "@/modules/sales";
import { pageCtx } from "./page-context";

export const dynamic = "force-dynamic";

interface Summary {
  salesCount: number;
  revenue: Money;
  costOfGoods: Money;
  expenses: Money;
  expensesByCategory: { category: string; total: Money }[];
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
}
interface Stock {
  id: string;
  name: string;
  unit: string;
  onHand: string;
  reorderLevel: string;
}

export default async function OverviewPage() {
  const ctx = await pageCtx();
  const to = today(ctx.business.timezone);
  const from = `${to.slice(0, 8)}01`;
  const month = new Intl.DateTimeFormat("en", { month: "long", timeZone: "UTC" }).format(new Date(to));

  const [summary, pending, lowStock, recent] = await Promise.all([
    hasRole(ctx.role, "manager") ? (runQuery(ctx, businessSummary, { from, to }) as Promise<Summary>) : null,
    runQuery(ctx, listApprovals, { limit: 5 }) as Promise<ApprovalItem[]>,
    runQuery(ctx, listProducts, { lowStockOnly: true, limit: 6 }) as Promise<Stock[]>,
    runQuery(ctx, listSales, { from, to, limit: 6 }) as Promise<Sale[]>,
  ]);

  return (
    <Shell ctx={ctx} current="/">
      {summary && <Figures summary={summary} month={month} />}
      <div className="mt-4 grid items-start gap-4 md:grid-cols-2">
        {pending.length > 0 && (
          <div className="md:col-span-2">
            <Panel title="Waiting for a decision">
              <ApprovalList items={pending} isOwner={ctx.role === "owner"} />
            </Panel>
          </div>
        )}
        <Panel title="Running low">
          {lowStock.length === 0 ? (
            <p className="text-muted">Every product is above its reorder level.</p>
          ) : (
            <ul className="space-y-2">
              {lowStock.map((item) => (
                <li key={item.id} className="flex justify-between gap-4">
                  <span className="min-w-0 break-words">{item.name}</span>
                  <span className="shrink-0 text-right text-warn">
                    {item.onHand} {item.unit} left
                    <span className="block text-sm text-muted">reorder at {item.reorderLevel}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title={`Latest sales in ${month}`}>
          {recent.length === 0 ? (
            <p className="text-muted">No sales recorded yet this month.</p>
          ) : (
            <ul className="space-y-2">
              {recent.map((sale) => (
                <li key={sale.id} className="flex justify-between gap-4">
                  <span className="min-w-0 break-words">
                    {sale.customer ?? "Walk-in"}
                    <span className="block text-sm text-muted">
                      #{sale.number}, {sale.date}
                    </span>
                  </span>
                  <span className="shrink-0 tabular-nums">{sale.total.display}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        {summary && <Expenses summary={summary} />}
      </div>
    </Shell>
  );
}

function Figures({ summary, month }: { summary: Summary; month: string }) {
  const tiles = [
    { label: "Revenue", value: summary.revenue, note: `${summary.salesCount} ${summary.salesCount === 1 ? "sale" : "sales"}` },
    { label: "Money in", value: summary.cashIn, note: "received from customers" },
    { label: "Money out", value: summary.cashOut, note: "expenses and suppliers" },
    { label: "Customers owe", value: summary.customersOweNow, note: "as of now" },
  ];
  return (
    <section aria-label={`${month} figures`}>
      <h1 className="text-muted">Net profit in {month}</h1>
      <p className="text-4xl font-semibold tracking-tight break-words sm:text-5xl">{summary.netProfit.display}</p>
      <p className="mt-1 text-sm text-muted">
        Revenue less {summary.costOfGoods.display} cost of goods and {summary.expenses.display} expenses
      </p>
      <dl className="mt-5 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line lg:grid-cols-4">
        {tiles.map((tile) => (
          <div key={tile.label} className="bg-surface p-3 sm:p-4">
            <dt className="text-sm text-muted">{tile.label}</dt>
            <dd className="mt-1 text-[17px] font-semibold break-words sm:text-xl">{tile.value.display}</dd>
            <dd className="text-sm text-muted">{tile.note}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Expenses({ summary }: { summary: Summary }) {
  const largest = summary.expensesByCategory[0]?.total.minor ?? 0;
  return (
    <div className="md:col-span-2">
      <Panel title="Where the money went">
        {largest === 0 ? (
          <p className="text-muted">No expenses recorded yet this month.</p>
        ) : (
          <ul className="space-y-3">
            {summary.expensesByCategory.map(({ category, total }) => (
              <li key={category}>
                <div className="flex justify-between gap-4">
                  <span className="capitalize">{category.replace("_", " ")}</span>
                  <span className="tabular-nums">{total.display}</span>
                </div>
                <div aria-hidden className="mt-1 h-2 rounded-r-[4px] bg-brand" style={{ width: `${(total.minor / largest) * 100}%` }} />
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
