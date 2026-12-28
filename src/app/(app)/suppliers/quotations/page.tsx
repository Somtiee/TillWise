import type { Metadata } from "next";
import Link from "next/link";
import { fullDate } from "@/components/charts/format";
import { OpenEntry } from "@/components/entry/open-entry";
import { Page } from "@/components/shell/page";
import { SupplierTabs } from "@/components/section-tabs";
import { Card, PageHeader } from "@/components/ui/card";
import { Chip, Empty } from "@/components/ui/states";
import { QuotationPicker } from "@/components/quotation-picker";
import type { Money } from "@/core/money";
import { runQuery } from "@/core/operations";
import { listQuotations } from "@/modules/quotations";
import { managerCtx } from "../../../page-context";

export const metadata: Metadata = { title: "Quotations" };

interface Quote {
  id: string;
  supplier: { id: string; name: string };
  quotedOn: string;
  validUntil: string | null;
  deliveryDays: number | null;
  deliveryFee: Money;
  paymentTerms: string | null;
  conditions: string | null;
  status: string;
  notes: string | null;
  lineCount: number;
  subtotal: Money;
  total: Money;
}

function QuoteStatus({ status }: { status: string }) {
  if (status === "accepted") return <Chip tone="ok">Accepted</Chip>;
  if (status === "declined") return <Chip tone="danger">Declined</Chip>;
  if (status === "expired") return <Chip tone="neutral">Expired</Chip>;
  return <Chip tone="brand">Open</Chip>;
}

export default async function QuotationsPage() {
  const ctx = await managerCtx();
  const quotes = (await runQuery(ctx, listQuotations, { limit: 100 })) as Quote[];
  return (
    <Page>
      <PageHeader title="Quotations" note="Offers suppliers have given. Compare them before you decide.">
        <OpenEntry entry={{ kind: "quotation" }} variant="primary" icon="plus">Save quotation</OpenEntry>
      </PageHeader>
      <SupplierTabs current="quotations" />
      {quotes.length < 2 ? null : (
        <Card title="Compare two or more" order={1}>
          <QuotationPicker quotes={quotes.map((q) => ({ id: q.id, label: `${q.supplier.name} · ${fullDate(q.quotedOn)} · ${q.total.display}` }))} />
        </Card>
      )}
      <Card title="All quotations" flush order={2}>
        {quotes.length === 0 ? (
          <Empty icon="documents" title="No quotations" action={<OpenEntry entry={{ kind: "quotation" }}>Save one</OpenEntry>}>
            Record offers your suppliers give you so you can pick the best one.
          </Empty>
        ) : (
          <ul className="divide-y divide-line">
            {quotes.map((quote) => (
              <li key={quote.id} className="flex items-baseline justify-between gap-3 px-4 py-3 sm:px-5">
                <span className="min-w-0 flex-1">
                  <Link href={`/suppliers/${quote.supplier.id}`} className="block truncate font-medium hover:text-brand hover:underline">{quote.supplier.name}</Link>
                  <span className="block text-sm text-muted">
                    Quoted {fullDate(quote.quotedOn)}
                    {quote.validUntil ? `, valid until ${fullDate(quote.validUntil)}` : ""}
                    {quote.deliveryDays !== null ? `, ~${quote.deliveryDays} day${quote.deliveryDays === 1 ? "" : "s"} to deliver` : ""}
                    {quote.paymentTerms ? ` · ${quote.paymentTerms}` : ""}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="figures block font-semibold">{quote.total.display}</span>
                  <QuoteStatus status={quote.status} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </Page>
  );
}
