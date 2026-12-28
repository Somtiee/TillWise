import type { Metadata } from "next";
import Link from "next/link";
import { fullDate } from "@/components/charts/format";
import { OpenEntry } from "@/components/entry/open-entry";
import { Page } from "@/components/shell/page";
import { Back, Facts } from "@/components/ui/facts";
import { Card, PageHeader } from "@/components/ui/card";
import { Chip, Empty } from "@/components/ui/states";
import { DataTable } from "@/components/ui/table";
import type { Money } from "@/core/money";
import { getOrder } from "@/modules/orders";
import { managerCtx } from "../../../../page-context";
import { readOr404 } from "../../../../page-query";

export const metadata: Metadata = { title: "Purchase order" };

interface OrderItem {
  id: string;
  productId: string;
  name: string;
  unit: string;
  ordered: string;
  orderedMilli: number;
  received: string;
  receivedMilli: number;
  outstanding: string;
  outstandingMilli: number;
  unitCost: Money;
  lineTotal: Money;
}
interface Order {
  id: string;
  number: number;
  status: string;
  supplier: { id: string; name: string; phone: string | null; email: string | null };
  orderedOn: string;
  expectedOn: string | null;
  deliveryFee: Money;
  paymentTerms: string | null;
  note: string | null;
  total: Money;
  subtotal: Money;
  quotationId: string | null;
  items: OrderItem[];
  approvedAt: string | null;
  sentAt: string | null;
  closedAt: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  createdBy: string | null;
  percentReceived: number;
}

function StatusChip({ status, percent }: { status: string; percent: number }) {
  if (status === "voided") return <Chip tone="danger">Voided</Chip>;
  if (status === "received") return <Chip tone="ok">Fully received</Chip>;
  if (status === "partial") return <Chip tone="brand">{percent}% received</Chip>;
  if (status === "sent") return <Chip tone="brand">Sent to supplier</Chip>;
  if (status === "approved") return <Chip tone="brand">Released</Chip>;
  if (status === "closed") return <Chip tone="neutral">Closed</Chip>;
  return <Chip tone="neutral">Draft</Chip>;
}

export default async function OrderDetailPage({ params }: PageProps<"/suppliers/orders/[id]">) {
  const ctx = await managerCtx();
  const { id } = await params;
  const order = await readOr404<Order>(ctx, getOrder, { orderId: id });
  const canRelease = order.status === "draft";
  const canSend = order.status === "approved";
  const canReceive = ["sent", "partial", "approved"].includes(order.status);
  const canClose = ["sent", "partial"].includes(order.status);
  const canVoid = !["voided", "received", "closed"].includes(order.status);
  const receivable = order.items.filter((item) => item.outstandingMilli > 0);

  return (
    <Page>
      <Back href="/suppliers/orders">Purchase orders</Back>
      <PageHeader title={`PO #${order.number}`} note={<Link href={`/suppliers/${order.supplier.id}`} className="hover:text-brand">{order.supplier.name}</Link>}>
        {canRelease && (
          <OpenEntry entry={{ kind: "confirm", command: "release_purchase_order", input: { orderId: order.id }, title: `Release PO #${order.number}?`, note: "This marks the draft as ready to send to the supplier.", label: "Release" }} variant="primary">Release</OpenEntry>
        )}
        {canSend && (
          <OpenEntry entry={{ kind: "confirm", command: "send_purchase_order", input: { orderId: order.id }, title: `Mark PO #${order.number} sent?`, note: "Record that the order has been sent to the supplier.", label: "Mark sent" }} variant="primary">Mark sent</OpenEntry>
        )}
        {canReceive && receivable.length > 0 && (
          <OpenEntry entry={{ kind: "receive_order", orderId: order.id, orderNumber: order.number, supplier: order.supplier, items: receivable.map((item) => ({ productId: item.productId, name: item.name, unit: item.unit, outstanding: item.outstanding, outstandingMilli: item.outstandingMilli, unitCost: item.unitCost.display, unitCostMinor: item.unitCost.minor })) }} variant={order.status === "sent" || order.status === "partial" ? "primary" : "ghost"} icon="truck">Receive goods</OpenEntry>
        )}
        {canClose && (
          <OpenEntry entry={{ kind: "confirm", command: "close_purchase_order", input: { orderId: order.id }, title: `Close PO #${order.number}?`, note: "No more goods will be expected against it.", label: "Close", ask: { field: "reason", label: "Why are you closing it?", placeholder: "Supplier can't deliver the rest" } }}>Close</OpenEntry>
        )}
        {canVoid && (
          <OpenEntry entry={{ kind: "confirm", command: "void_purchase_order", input: { orderId: order.id }, title: `Cancel PO #${order.number}?`, note: "Cancel an order that will not go ahead.", label: "Cancel", danger: true, ask: { field: "reason", label: "Why are you cancelling it?", placeholder: "Ordered wrong items" } }}>Cancel</OpenEntry>
        )}
      </PageHeader>
      <div className="grid gap-4 @5xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Card title="Order" order={1}>
          <Facts
            rows={[
              { label: "Status", value: <StatusChip status={order.status} percent={order.percentReceived} /> },
              { label: "Ordered", value: fullDate(order.orderedOn) },
              order.expectedOn ? { label: "Expected", value: fullDate(order.expectedOn) } : null,
              order.paymentTerms ? { label: "Payment terms", value: order.paymentTerms } : null,
              order.deliveryFee.minor > 0 ? { label: "Delivery fee", value: order.deliveryFee.display } : null,
              { label: "Subtotal", value: order.subtotal.display },
              { label: "Total", value: order.total.display },
              order.quotationId ? { label: "From quotation", value: <Link href={`/suppliers/quotations/${order.quotationId}`} className="text-brand hover:underline">View</Link> } : null,
              order.createdBy ? { label: "Created by", value: order.createdBy } : null,
            ]}
          />
          {order.note && <p className="mt-3 border-t border-line pt-3 text-sm text-muted whitespace-pre-line">{order.note}</p>}
          {order.voidReason && <p className="mt-3 border-t border-line pt-3 text-sm text-danger whitespace-pre-line">Cancelled: {order.voidReason}</p>}
        </Card>
        <Card title="Lines" flush order={2}>
          {order.items.length === 0 ? (
            <Empty icon="briefcase" title="No lines">An order needs at least one line.</Empty>
          ) : (
            <DataTable
              label="Lines"
              rows={order.items}
              columns={[
                { header: "Product", grow: true, cell: (row) => <Link href={`/inventory/${row.productId}`} className="font-medium hover:text-brand hover:underline">{row.name}</Link> },
                { header: "Ordered", align: "right", cell: (row) => <span className="tabular-nums">{row.ordered} {row.unit}</span> },
                { header: "Received", align: "right", cell: (row) => <span className="tabular-nums">{row.received} {row.unit}</span> },
                { header: "Outstanding", align: "right", cell: (row) => row.outstandingMilli > 0 ? <span className="tabular-nums text-warn">{row.outstanding} {row.unit}</span> : <span className="text-muted">—</span> },
                { header: "Unit cost", align: "right", cell: (row) => <span className="tabular-nums">{row.unitCost.display}</span> },
                { header: "Line total", align: "right", cell: (row) => <span className="font-semibold tabular-nums">{row.lineTotal.display}</span> },
              ]}
              mobile={(row) => (
                <div className="space-y-1">
                  <Link href={`/inventory/${row.productId}`} className="block truncate font-medium hover:text-brand hover:underline">{row.name}</Link>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="text-muted">{row.received}/{row.ordered} {row.unit} at {row.unitCost.display}</span>
                    <span className="figures font-semibold">{row.lineTotal.display}</span>
                  </div>
                </div>
              )}
            />
          )}
        </Card>
      </div>
    </Page>
  );
}
