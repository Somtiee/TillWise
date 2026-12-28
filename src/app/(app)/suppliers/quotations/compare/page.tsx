import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { z } from "zod";
import { fullDate } from "@/components/charts/format";
import { OpenEntry } from "@/components/entry/open-entry";
import { QuoteStatus } from "@/components/procurement";
import { Page } from "@/components/shell/page";
import type { OrderPrefill } from "@/components/shell/ui-state";
import { Card, PageHeader } from "@/components/ui/card";
import { Back } from "@/components/ui/facts";
import { MakePaper } from "@/components/reports/make-paper";
import { Icon } from "@/components/icons";
import { Chip, Empty } from "@/components/ui/states";
import type { Money } from "@/core/money";
import { compareQuotations } from "@/modules/quotations";
import { managerCtx } from "../../../../page-context";
import { readOr404 } from "../../../../page-query";

export const metadata: Metadata = { title: "Compare quotations" };

type Cell = { quotationId: string; missing: true } | { quotationId: string; missing: false; quantity: string; unit: string; unitCost: Money; perUnit: Money | null; total: Money; isLowest: boolean };
interface Comparison {
  totalsComparable: boolean;
  why: string[];
  lines: { key: string; name: string; comparable: boolean; unit: string | null; cells: Cell[] }[];
  quotes: {
    id: string;
    supplier: { id: string; name: string };
    status: string;
    expired: boolean;
    quotedOn: string;
    validUntil: string | null;
    deliveryDays: number | null;
    isFastest: boolean;
    deliveryFee: Money;
    paymentTerms: string | null;
    conditions: string | null;
    subtotal: Money;
    total: Money;
    isLowestTotal: boolean;
    aboveLowest: Money | null;
    order: OrderPrefill;
  }[];
}

const Row = ({ label, note, children }: { label: string; note?: ReactNode; children: ReactNode }) => (
  <tr className="border-b border-line last:border-0">
    <th scope="row" className="sticky left-0 z-10 w-36 min-w-28 bg-surface px-3 py-3 text-left align-top text-sm font-medium sm:pl-5">
      {label}
      {note}
    </th>
    {children}
  </tr>
);
const Fact = ({ children, strong }: { children: ReactNode; strong?: boolean }) => <td className={`min-w-44 px-3 py-3 align-top ${strong ? "figures text-lg" : ""}`}>{children}</td>;

export default async function CompareQuotationsPage({ searchParams }: PageProps<"/suppliers/quotations/compare">) {
  const ctx = await managerCtx();
  const { ids } = await searchParams;
  const quotationIds = [...new Set([ids ?? []].flat())].filter((id) => z.uuid().safeParse(id).success).slice(0, 6);
  if (quotationIds.length < 2) {
    return (
      <Page>
        <Back href="/suppliers/quotations">Quotations</Back>
        <PageHeader title="Compare quotations" />
        <Card><Empty icon="documents" title="Pick two or more">Go back to Quotations and tick at least two to compare.</Empty></Card>
      </Page>
    );
  }
  const { quotes, lines, totalsComparable, why } = await readOr404<Comparison>(ctx, compareQuotations, { quotationIds });
  return (
    <Page>
      <Back href="/suppliers/quotations">Quotations</Back>
      <PageHeader title="Compare quotations" note="The lowest price is marked where prices can fairly be compared. Weigh it against delivery time, payment terms and conditions before you choose.">
        <MakePaper size="md" icon="reports" kind="quotation_comparison" params={{ quotationIds }}>Make a report</MakePaper>
      </PageHeader>
      {!totalsComparable && (
        <div className="rise mb-4 flex gap-2.5 rounded-control bg-warn-soft px-3 py-2.5 text-warn">
          <Icon name="alert" className="mt-0.5 size-4 shrink-0" />
          <div>
            <p className="font-semibold">These totals are not for the same goods, so no lowest total is marked.</p>
            <ul className="mt-1 list-disc pl-4 text-sm">{why.map((reason) => <li key={reason}>{reason}.</li>)}</ul>
          </div>
        </div>
      )}
      <Card flush order={1}>
        <div className="overflow-x-auto rounded-card">
          <table aria-label="Quotations side by side" className="w-full">
            <thead>
              <Row label="Supplier">
                {quotes.map((quote) => (
                  <th key={quote.id} scope="col" className="min-w-44 px-3 py-3 text-left align-top">
                    <Link href={`/suppliers/${quote.supplier.id}`} className="block font-semibold hover:text-brand hover:underline">{quote.supplier.name}</Link>
                    <Link href={`/suppliers/quotations/${quote.id}`} className="mb-1.5 block text-sm font-normal text-muted hover:text-brand">Quoted {fullDate(quote.quotedOn)}</Link>
                    <QuoteStatus status={quote.status} expired={quote.expired} />
                  </th>
                ))}
              </Row>
            </thead>
            <tbody>
              {lines.map((line) => (
                <Row key={line.key} label={line.name} note={!line.comparable && <span className="mt-1 block text-xs font-normal text-warn">Different units, so costs are not compared</span>}>
                  {line.cells.map((cell) => (
                    <Fact key={cell.quotationId}>
                      {cell.missing ? <span className="text-muted">Not quoted</span> : (
                        <>
                          <span className="block tabular-nums"><span className="font-semibold">{cell.unitCost.display}</span> per {cell.unit}</span>
                          {cell.perUnit && <span className="block text-sm tabular-nums">{cell.perUnit.display} per {line.unit}</span>}
                          <span className="block text-sm text-muted tabular-nums">{cell.quantity} {cell.unit}, {cell.total.display}</span>
                          {cell.isLowest && <span className="mt-1 block"><Chip tone="ok">Lowest cost</Chip></span>}
                        </>
                      )}
                    </Fact>
                  ))}
                </Row>
              ))}
              <Row label="Delivery fee">{quotes.map((quote) => <Fact key={quote.id}><span className="tabular-nums">{quote.deliveryFee.display}</span></Fact>)}</Row>
              <Row label="Total">
                {quotes.map((quote) => (
                  <Fact key={quote.id} strong>
                    {quote.total.display}
                    {quote.isLowestTotal && <span className="mt-1 block"><Chip tone="ok">Lowest total</Chip></span>}
                    {quote.aboveLowest && <span className="block text-sm font-normal text-muted">{quote.aboveLowest.display} more</span>}
                  </Fact>
                ))}
              </Row>
              <Row label="Delivery">
                {quotes.map((quote) => <Fact key={quote.id}>{quote.deliveryDays === null ? <span className="text-muted">Not said</span> : quote.deliveryDays === 0 ? "Same day" : `${quote.deliveryDays} day${quote.deliveryDays === 1 ? "" : "s"}`}{quote.isFastest && <span className="mt-1 block"><Chip tone="brand">Fastest</Chip></span>}</Fact>)}
              </Row>
              <Row label="Payment">{quotes.map((quote) => <Fact key={quote.id}>{quote.paymentTerms ?? <span className="text-muted">Not said</span>}</Fact>)}</Row>
              <Row label="Good until">{quotes.map((quote) => <Fact key={quote.id}>{quote.validUntil ? fullDate(quote.validUntil) : <span className="text-muted">Not said</span>}</Fact>)}</Row>
              <Row label="Conditions">{quotes.map((quote) => <Fact key={quote.id}>{quote.conditions ?? <span className="text-muted">None recorded</span>}</Fact>)}</Row>
              <Row label="Choose">
                {quotes.map((quote) => (
                  <Fact key={quote.id}>
                    {quote.status === "open" ? <OpenEntry entry={{ kind: "order", supplier: quote.supplier, quotationId: quote.id, prefill: quote.order }} aria-label={`Order from ${quote.supplier.name}`}>Order from this</OpenEntry> : <QuoteStatus status={quote.status} />}
                  </Fact>
                ))}
              </Row>
            </tbody>
          </table>
        </div>
      </Card>
    </Page>
  );
}
