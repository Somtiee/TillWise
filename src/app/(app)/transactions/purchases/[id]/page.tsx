import type { Metadata } from "next";
import Link from "next/link";
import { fullDate } from "@/components/charts/format";
import { Papers } from "@/components/documents/papers";
import { OpenEntry } from "@/components/entry/open-entry";
import { Page } from "@/components/shell/page";
import { Card, PageHeader } from "@/components/ui/card";
import { Back, Facts } from "@/components/ui/facts";
import { Chip } from "@/components/ui/states";
import { DataTable } from "@/components/ui/table";
import { formatAmount, type Money } from "@/core/money";
import { getPurchase } from "@/modules/suppliers";
import { pageCtx } from "../../../../page-context";
import { readOr404 } from "../../../../page-query";

export const metadata: Metadata = { title: "Delivery" };

interface Purchase {
  id: string;
  number: number;
  date: string;
  recordedBy: string | null;
  supplier: { id: string; name: string } | null;
  order: { id: string; number: number } | null;
  reference: string | null;
  invoice: { total: Money; invoicedOn: string | null; differsBy: Money | null } | null;
  dueOn: string | null;
  note: string | null;
  status: string;
  voidReason: string | null;
  items: { id: string; productId: string; name: string; unit: string; quantity: string; unitCost: Money; total: Money }[];
  total: Money;
  paid: Money;
  owed: Money;
}

export default async function PurchasePage({ params }: PageProps<"/transactions/purchases/[id]">) {
  const ctx = await pageCtx();
  const purchase = await readOr404<Purchase>(ctx, getPurchase, { purchaseId: (await params).id });
  const live = purchase.status === "received";
  return (
    <Page>
      <Back href="/suppliers">Suppliers</Back>
      <PageHeader title={`Delivery ${purchase.number}`} note={`${purchase.supplier?.name ?? "No supplier recorded"}, ${fullDate(purchase.date)}`}>
        {live && purchase.owed.minor > 0 && purchase.supplier && <OpenEntry variant="primary" entry={{ kind: "pay_supplier", supplier: { id: purchase.supplier.id, name: purchase.supplier.name, owed: purchase.owed.display } }}>Pay supplier</OpenEntry>}
        {live && <OpenEntry icon="documents" entry={{ kind: "supplier_invoice", purchase: { id: purchase.id, number: purchase.number, reference: purchase.reference, dueOn: purchase.dueOn, totalMinor: purchase.total.minor }, prefill: purchase.invoice ? { invoicedOn: purchase.invoice.invoicedOn ?? undefined, total: formatAmount(purchase.invoice.total.minor, ctx.business.currency) } : undefined }}>{purchase.invoice ? "Edit invoice" : "Record invoice"}</OpenEntry>}
        {live && (
          <OpenEntry variant="ghost" entry={{ kind: "confirm", command: "void_purchase", input: { purchaseId: purchase.id }, title: `Void delivery ${purchase.number}?`, note: "For a delivery entered by mistake. Its goods come back out of stock and any payment made with it is reversed. The record stays, marked as voided.", label: "Void this delivery", danger: true, ask: { field: "reason", label: "Why?", placeholder: "Entered twice" } }}>Void</OpenEntry>
        )}
      </PageHeader>
      <div className="grid items-start gap-4 @4xl:grid-cols-[minmax(0,1fr)_20rem]">
        <Card title="What came" flush>
          <DataTable
            label="Goods received"
            rows={purchase.items}
            columns={[
              { header: "Product", cell: (row) => <Link href={`/inventory/${row.productId}`} className="font-medium hover:text-brand hover:underline">{row.name}</Link> },
              { header: "Quantity", align: "right", cell: (row) => `${row.quantity} ${row.unit}` },
              { header: "Cost of one", align: "right", cell: (row) => row.unitCost.display },
              { header: "Total", align: "right", cell: (row) => <span className="font-semibold">{row.total.display}</span> },
            ]}
            mobile={(row) => (
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0"><span className="block font-medium">{row.name}</span><span className="block text-sm text-muted">{row.quantity} {row.unit} at {row.unitCost.display}</span></span>
                <span className="figures shrink-0">{row.total.display}</span>
              </div>
            )}
          />
        </Card>
        <div className="grid min-w-0 gap-4">
        <Card title="Payment" action={live ? <Chip tone={purchase.owed.minor > 0 ? "warn" : "ok"}>{purchase.owed.minor > 0 ? "Money owed" : "Paid"}</Chip> : <Chip tone="danger">Voided</Chip>}>
          <Facts
            rows={[
              { label: "Total", value: purchase.total.display },
              { label: "Paid", value: purchase.paid.display },
              { label: "Still owed", value: purchase.owed.display },
              purchase.order && { label: "Ordered on", value: `PO #${purchase.order.number}`, href: `/suppliers/orders/${purchase.order.id}` },
              { label: "Supplier's invoice", value: purchase.reference ?? "Not recorded" },
              purchase.invoice?.invoicedOn && { label: "Invoice date", value: fullDate(purchase.invoice.invoicedOn) },
              purchase.invoice?.differsBy && { label: "Invoice total", value: `${purchase.invoice.total.display}, not the value received` },
              purchase.dueOn && { label: "Pay it by", value: fullDate(purchase.dueOn) },
              purchase.note && { label: "Note", value: purchase.note },
              !live && { label: "Voided because", value: purchase.voidReason ?? "" },
              { label: "Recorded by", value: purchase.recordedBy ?? "Someone" },
            ]}
          />
        </Card>
        <Papers ctx={ctx} record={{ type: "purchase", id: purchase.id, label: `Delivery ${purchase.number}` }} upload={{ category: "supplier_invoice", supplierId: purchase.supplier?.id }} />
        </div>
      </div>
    </Page>
  );
}
