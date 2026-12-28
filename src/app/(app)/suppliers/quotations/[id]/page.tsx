import type { Metadata } from "next";
import Link from "next/link";
import { fullDate } from "@/components/charts/format";
import { Papers } from "@/components/documents/papers";
import { OpenEntry } from "@/components/entry/open-entry";
import { QuoteStatus } from "@/components/procurement";
import { Page } from "@/components/shell/page";
import type { OrderPrefill } from "@/components/shell/ui-state";
import { Card, PageHeader } from "@/components/ui/card";
import { Back, Facts } from "@/components/ui/facts";
import { DataTable } from "@/components/ui/table";
import type { Money } from "@/core/money";
import { getQuotation } from "@/modules/quotations";
import { managerCtx } from "../../../../page-context";
import { readOr404 } from "../../../../page-query";

export const metadata: Metadata = { title: "Quotation" };

interface Quotation {
  id: string;
  supplier: { id: string; name: string };
  quotedOn: string;
  validUntil: string | null;
  deliveryFee: Money;
  deliveryDays: number | null;
  paymentTerms: string | null;
  conditions: string | null;
  status: string;
  expired: boolean;
  notes: string | null;
  order: OrderPrefill;
  orders: { id: string; number: number; status: string }[];
  items: { id: string; productId: string | null; name: string; unit: string; holds: string | null; quantity: string; unitCost: Money; total: Money }[];
  subtotal: Money;
  total: Money;
}

export default async function QuotationPage({ params }: PageProps<"/suppliers/quotations/[id]">) {
  const ctx = await managerCtx();
  const quote = await readOr404<Quotation>(ctx, getQuotation, { quotationId: (await params).id });
  const { supplier } = quote;
  const mark = (status: "declined" | "open", title: string, note: string, label: string) => (
    <OpenEntry entry={{ kind: "confirm", command: "update_quotation_status", input: { quotationId: quote.id, status }, title, note, label }}>{label}</OpenEntry>
  );
  return (
    <Page>
      <Back href="/suppliers/quotations">Quotations</Back>
      <PageHeader title={`Quotation from ${supplier.name}`} note={`Quoted ${fullDate(quote.quotedOn)}`}>
        {quote.status === "open" && <OpenEntry variant="primary" icon="briefcase" entry={{ kind: "order", supplier, quotationId: quote.id, prefill: quote.order }}>Order from this</OpenEntry>}
        {quote.status === "open" && mark("declined", "Decline this quotation?", "It stays on file, marked as declined. The supplier is not told.", "Decline")}
        {["declined", "expired"].includes(quote.status) && mark("open", "Open it again?", "You can compare it and order from it again.", "Open again")}
      </PageHeader>
      <div className="grid items-start gap-4 @4xl:grid-cols-[minmax(0,1fr)_20rem]">
        <Card title="What they offered" flush order={1}>
          <DataTable
            label="Quoted goods"
            rows={quote.items}
            columns={[
              { header: "Item", grow: true, cell: (row) => <>{row.productId ? <Link href={`/inventory/${row.productId}`} className="block truncate font-medium hover:text-brand hover:underline">{row.name}</Link> : <span className="block truncate font-medium">{row.name}</span>}{row.holds && <span className="block text-sm text-muted">One {row.unit} holds {row.holds}</span>}</> },
              { header: "Quantity", align: "right", cell: (row) => `${row.quantity} ${row.unit}` },
              { header: "Cost of one", align: "right", cell: (row) => row.unitCost.display },
              { header: "Total", align: "right", cell: (row) => <span className="font-semibold">{row.total.display}</span> },
            ]}
            mobile={(row) => (
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0"><span className="block font-medium">{row.name}</span><span className="block text-sm text-muted">{row.quantity} {row.unit} at {row.unitCost.display}{row.holds && `, one ${row.unit} holds ${row.holds}`}</span></span>
                <span className="figures shrink-0">{row.total.display}</span>
              </div>
            )}
          />
        </Card>
        <div className="grid min-w-0 gap-4">
        <Card title="Terms" action={<QuoteStatus status={quote.status} expired={quote.expired} />} order={2}>
          <Facts
            rows={[
              { label: "Supplier", value: supplier.name, href: `/suppliers/${supplier.id}` },
              { label: "Goods", value: quote.subtotal.display },
              { label: "Delivery fee", value: quote.deliveryFee.display },
              { label: "Total", value: quote.total.display },
              quote.validUntil && { label: "Good until", value: fullDate(quote.validUntil) },
              quote.deliveryDays !== null && { label: "Delivery", value: `${quote.deliveryDays} day${quote.deliveryDays === 1 ? "" : "s"}` },
              quote.paymentTerms && { label: "Payment", value: quote.paymentTerms },
              quote.conditions && { label: "Conditions", value: quote.conditions },
              quote.notes && { label: "Notes", value: quote.notes },
              ...quote.orders.map((order) => ({ label: "Ordered on", value: `PO #${order.number}`, href: `/suppliers/orders/${order.id}` })),
            ]}
          />
        </Card>
        <Papers ctx={ctx} order={3} record={{ type: "quotation", id: quote.id, label: `Quotation from ${supplier.name}` }} upload={{ category: "supplier_quotation", supplierId: supplier.id }} />
        </div>
      </div>
    </Page>
  );
}
