import type { Metadata } from "next";
import Link from "next/link";
import { fullDate } from "@/components/charts/format";
import { OpenEntry } from "@/components/entry/open-entry";
import { Page } from "@/components/shell/page";
import { Back } from "@/components/ui/facts";
import { Card, PageHeader } from "@/components/ui/card";
import { Chip, Empty } from "@/components/ui/states";
import type { Money } from "@/core/money";
import { runQuery } from "@/core/operations";
import { compareQuotations, getQuotation } from "@/modules/quotations";
import { managerCtx } from "../../../../page-context";

export const metadata: Metadata = { title: "Compare quotations" };

interface Cell {
  quotationId: string;
  missing: boolean;
  quantity?: string;
  unit?: string;
  unitCost?: Money;
  unitCostMinor?: number;
  total?: Money;
  totalMinor?: number;
}
interface Line {
  key: string;
  name: string;
  unit: string | null;
  mixedUnits: boolean;
  lowest: number | null;
  highest: number | null;
  cells: Cell[];
}
interface Quote {
  id: string;
  supplier: { id: string; name: string };
  quotedOn: string;
  validUntil: string | null;
  deliveryDays: number | null;
  deliveryFee: Money;
  deliveryFeeMinor: number;
  paymentTerms: string | null;
  conditions: string | null;
  subtotal: Money;
  subtotalMinor: number;
  total: Money;
  totalMinor: number;
  isLowestTotal: boolean;
  savingsVsHighest: Money;
}
interface QuoteItems {
  id: string;
  items: { productId: string | null; quantity: string; quantityMilli: number; unit: string; unitCost: Money }[];
}

export default async function CompareQuotationsPage({ searchParams }: PageProps<"/suppliers/quotations/compare">) {
  const ctx = await managerCtx();
  const sp = await searchParams;
  const raw = sp.ids;
  const ids = (Array.isArray(raw) ? raw : raw ? [raw] : []).slice(0, 6).filter(Boolean) as string[];
  if (ids.length < 2) {
    return (
      <Page>
        <Back href="/suppliers/quotations">Quotations</Back>
        <PageHeader title="Compare quotations" />
        <Card>
          <Empty icon="documents" title="Pick two or more">Go back to Quotations and tick at least two to compare.</Empty>
        </Card>
      </Page>
    );
  }
  const data = (await runQuery(ctx, compareQuotations, { quotationIds: ids })) as { quotes: Quote[]; lines: Line[] };
  const orderedQuotes = data.quotes;
  // Fetch each quote's own lines so we can build "Create order" with the right prefill.
  const details = await Promise.all(orderedQuotes.map((q) => runQuery(ctx, getQuotation, { quotationId: q.id })) as Promise<QuoteItems>[]);
  const detailById = new Map(details.map((d) => [d.id, d]));

  return (
    <Page>
      <Back href="/suppliers/quotations">Quotations</Back>
      <PageHeader title="Compare quotations" note="Side by side. The cheapest total is highlighted." />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 w-48 border-b border-line bg-bg px-3 py-3 text-left align-top text-xs font-semibold uppercase tracking-wide text-muted">Line</th>
              {orderedQuotes.map((quote) => (
                <th key={quote.id} className={`border-b border-line px-3 py-3 text-left align-top ${quote.isLowestTotal ? "bg-ok-soft" : ""}`}>
                  <Link href={`/suppliers/${quote.supplier.id}`} className="block font-semibold hover:text-brand hover:underline">{quote.supplier.name}</Link>
                  <p className="text-xs text-muted">Quoted {fullDate(quote.quotedOn)}</p>
                  {quote.validUntil && <p className="text-xs text-muted">Valid until {fullDate(quote.validUntil)}</p>}
                  {quote.deliveryDays !== null && <p className="text-xs text-muted">~{quote.deliveryDays} day{quote.deliveryDays === 1 ? "" : "s"} to deliver</p>}
                  {quote.paymentTerms && <p className="text-xs text-muted">{quote.paymentTerms}</p>}
                  {quote.isLowestTotal && <Chip tone="ok">Cheapest total</Chip>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.lines.map((line) => (
              <tr key={line.key}>
                <th scope="row" className="sticky left-0 z-10 border-b border-line bg-bg px-3 py-3 text-left align-top">
                  <span className="font-medium">{line.name}</span>
                  {line.mixedUnits && <p className="mt-1 text-xs text-warn">Units differ: compare per-unit carefully</p>}
                </th>
                {orderedQuotes.map((quote) => {
                  const cell = line.cells.find((c) => c.quotationId === quote.id);
                  if (!cell || cell.missing) {
                    return (
                      <td key={quote.id} className={`border-b border-line px-3 py-3 align-top text-muted ${quote.isLowestTotal ? "bg-ok-soft/30" : ""}`}>
                        Not quoted
                      </td>
                    );
                  }
                  const isBest = line.lowest !== null && cell.unitCostMinor === line.lowest && line.highest !== line.lowest;
                  const isWorst = line.highest !== null && cell.unitCostMinor === line.highest && line.highest !== line.lowest;
                  return (
                    <td key={quote.id} className={`border-b border-line px-3 py-3 align-top ${quote.isLowestTotal ? "bg-ok-soft/30" : ""}`}>
                      <p className="tabular-nums">{cell.quantity} {cell.unit} at <span className={isBest ? "font-semibold text-ok" : isWorst ? "text-danger" : ""}>{cell.unitCost!.display}</span></p>
                      <p className="text-sm text-muted tabular-nums">Line {cell.total!.display}</p>
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr>
              <th scope="row" className="sticky left-0 z-10 border-b border-line bg-bg px-3 py-3 text-left align-top">Delivery</th>
              {orderedQuotes.map((quote) => (
                <td key={quote.id} className={`border-b border-line px-3 py-3 align-top tabular-nums ${quote.isLowestTotal ? "bg-ok-soft/30" : ""}`}>
                  {quote.deliveryFee.display}
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row" className="sticky left-0 z-10 border-b border-line bg-bg px-3 py-3 text-left align-top">Subtotal</th>
              {orderedQuotes.map((quote) => (
                <td key={quote.id} className={`border-b border-line px-3 py-3 align-top tabular-nums ${quote.isLowestTotal ? "bg-ok-soft/30" : ""}`}>
                  {quote.subtotal.display}
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row" className="sticky left-0 z-10 px-3 py-3 text-left align-top">Total</th>
              {orderedQuotes.map((quote) => (
                <td key={quote.id} className={`px-3 py-3 align-top text-lg font-semibold tabular-nums ${quote.isLowestTotal ? "bg-ok-soft text-ok" : ""}`}>
                  {quote.total.display}
                  {!quote.isLowestTotal && quote.savingsVsHighest.minor > 0 && <p className="text-xs font-normal text-muted">+{quote.savingsVsHighest.display} vs cheapest</p>}
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row" className="sticky left-0 z-10 px-3 py-3 text-left align-top">Choose</th>
              {orderedQuotes.map((quote) => {
                const detail = detailById.get(quote.id);
                const prefill = detail?.items
                  .filter((item): item is typeof item & { productId: string } => item.productId !== null)
                  .map((item) => ({
                    productId: item.productId,
                    quantity: item.quantity,
                    unitCost: (item.unitCost.minor / 100).toFixed(2),
                  })) ?? [];
                return (
                  <td key={quote.id} className="px-3 py-3 align-top">
                    <OpenEntry
                      size="sm"
                      entry={{
                        kind: "order",
                        supplier: quote.supplier,
                        quotationId: quote.id,
                        prefill: { items: prefill, deliveryFee: quote.deliveryFeeMinor ? (quote.deliveryFeeMinor / 100).toFixed(2) : undefined, paymentTerms: quote.paymentTerms },
                      }}
                      variant={quote.isLowestTotal ? "primary" : "ghost"}
                    >Create order</OpenEntry>
                  </td>
                );
              })}
            </tr>
            {orderedQuotes.some((quote) => quote.conditions) && (
              <tr>
                <th scope="row" className="sticky left-0 z-10 px-3 py-3 text-left align-top">Conditions</th>
                {orderedQuotes.map((quote) => (
                  <td key={quote.id} className="px-3 py-3 align-top text-sm text-muted whitespace-pre-line">{quote.conditions ?? "—"}</td>
                ))}
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Page>
  );
}
