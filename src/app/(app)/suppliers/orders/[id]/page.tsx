import type { Metadata } from "next";
import Link from "next/link";
import { fullDate } from "@/components/charts/format";
import { Papers } from "@/components/documents/papers";
import { OpenEntry } from "@/components/entry/open-entry";
import { OrderStatus } from "@/components/procurement";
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
  closeReason: string | null;
  deliveries: { id: string; number: number; receivedOn: string; reference: string | null; status: string; total: Money }[];
  voidedAt: string | null;
  voidReason: string | null;
  createdBy: string | null;
  percentReceived: number;
}

export default async function OrderDetailPage({ params }: PageProps<"/suppliers/orders/[id]">) {
  const ctx = await managerCtx();
  const { id } = await params;
  const order = await readOr404<Order>(ctx, getOrder, { orderId: id });
  const isOwner = ctx.role === "owner";
  const { status } = order;
  const waiting = ["approved", "sent", "partial"].includes(status);
  const receivable = order.items.filter((item) => item.outstandingMilli > 0);
  const confirm = { kind: "confirm" as const, input: { orderId: order.id } };

  return (
    <Page>
      <Back href="/suppliers/orders">Purchase orders</Back>
      <PageHeader title={`PO #${order.number}`} note={<Link href={`/suppliers/${order.supplier.id}`} className="hover:text-brand">{order.supplier.name}</Link>}>
        {status === "draft" && (
          <OpenEntry variant="primary" entry={{ ...confirm, command: "approve_purchase_order", title: isOwner ? `Approve PO #${order.number}?` : `Ask for approval of PO #${order.number}?`, note: `${order.total.display} to ${order.supplier.name}. ${isOwner ? "After this it can be sent to the supplier." : "The owner approves purchase orders. Yours will wait for them."}`, label: isOwner ? "Approve order" : "Send to the owner" }}>{isOwner ? "Approve" : "Ask for approval"}</OpenEntry>
        )}
        {status === "approved" && (
          <OpenEntry variant="primary" entry={{ ...confirm, command: "send_purchase_order", title: `Have you sent PO #${order.number}?`, note: "TILLWISE does not contact the supplier. Send the order yourself, then note it here.", label: "Mark as sent" }}>Mark as sent</OpenEntry>
        )}
        {waiting && receivable.length > 0 && (
          <OpenEntry variant={status === "approved" ? "secondary" : "primary"} icon="truck" entry={{ kind: "receive_order", orderId: order.id, orderNumber: order.number, supplier: order.supplier, items: receivable.map((item) => ({ productId: item.productId, name: item.name, unit: item.unit, outstanding: item.outstanding, unitCost: item.unitCost.display, unitCostMinor: item.unitCost.minor })) }}>Receive goods</OpenEntry>
        )}
        {waiting && (
          <OpenEntry entry={{ ...confirm, command: "close_purchase_order", title: `Close PO #${order.number}?`, note: "Use this when the rest will not come. What already arrived stays as it is.", label: "Close order", ask: { field: "reason", label: "Why?", placeholder: "Supplier ran out" } }}>Close</OpenEntry>
        )}
        {["draft", "approved", "sent"].includes(status) && (
          <OpenEntry variant="ghost" entry={{ ...confirm, command: "void_purchase_order", title: `Cancel PO #${order.number}?`, note: `The order stays on file, marked as cancelled.${isOwner || status === "draft" ? "" : " The owner approves this."}`, label: "Cancel order", danger: true, ask: { field: "reason", label: "Why?", placeholder: "Ordered the wrong goods" } }}>Cancel order</OpenEntry>
        )}
      </PageHeader>
      <div className="grid items-start gap-4 @4xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="min-w-0 space-y-4">
        <Card title="Order" order={1}>
          <Facts
            rows={[
              { label: "Status", value: <OrderStatus status={order.status} percent={order.percentReceived} /> },
              { label: "Ordered", value: fullDate(order.orderedOn) },
              order.expectedOn ? { label: "Expected", value: fullDate(order.expectedOn) } : null,
              order.paymentTerms ? { label: "Payment terms", value: order.paymentTerms } : null,
                            { label: "Goods", value: order.subtotal.display },
              order.deliveryFee.minor > 0 ? { label: "Delivery fee", value: order.deliveryFee.display } : null,
              { label: "Total", value: order.total.display },
              order.quotationId ? { label: "From quotation", value: "View", href: `/suppliers/quotations/${order.quotationId}` } : null,
              order.createdBy ? { label: "Created by", value: order.createdBy } : null,
            ]}
          />
          {order.note && <p className="mt-3 border-t border-line pt-3 text-sm text-muted whitespace-pre-line">{order.note}</p>}
          {order.deliveryFee.minor > 0 && <p className="mt-3 border-t border-line pt-3 text-sm text-muted">The delivery fee is not part of the stock&rsquo;s value. When you pay it, record it as an expense.</p>}
          {order.closeReason && <p className="mt-3 border-t border-line pt-3 text-sm whitespace-pre-line">Closed: {order.closeReason}</p>}
          {order.voidReason && <p className="mt-3 border-t border-line pt-3 text-sm text-danger whitespace-pre-line">Cancelled: {order.voidReason}</p>}
        </Card>
        <Papers
          ctx={ctx}
          order={2}
          record={{ type: "order", id: order.id, label: `PO #${order.number}` }}
          upload={{ category: "purchase_order", supplierId: order.supplier.id }}
          make={[{ kind: "purchase_order", label: "Make the order paper", params: { orderId: order.id } }]}
        />
        </div>
        <div className="min-w-0 space-y-4">
        <Card title="Goods ordered" flush order={2}>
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
        <Card title="Deliveries against this order" flush order={3}>
          {order.deliveries.length === 0 ? (
            <p className="px-4 pb-4 text-sm text-muted sm:px-5">Nothing has arrived yet, so stock has not changed and nothing is owed.</p>
          ) : (
            <ul className="divide-y divide-line">
              {order.deliveries.map((delivery) => (
                <li key={delivery.id} className="flex items-baseline justify-between gap-3 px-4 py-3 sm:px-5">
                  <span className="min-w-0">
                    <Link href={`/transactions/purchases/${delivery.id}`} className="font-medium hover:text-brand hover:underline">Delivery {delivery.number}</Link>
                    <span className="block text-sm text-muted">{fullDate(delivery.receivedOn)}{delivery.reference ? `, invoice ${delivery.reference}` : ", no invoice recorded"}</span>
                  </span>
                  {delivery.status === "voided" ? <Chip tone="danger">Voided</Chip> : <span className="figures shrink-0">{delivery.total.display}</span>}
                </li>
              ))}
            </ul>
          )}
        </Card>
        </div>
      </div>
    </Page>
  );
}
