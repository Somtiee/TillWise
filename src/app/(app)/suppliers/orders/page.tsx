import type { Metadata } from "next";
import Link from "next/link";
import { fullDate } from "@/components/charts/format";
import { OpenEntry } from "@/components/entry/open-entry";
import { Page } from "@/components/shell/page";
import { SupplierTabs } from "@/components/section-tabs";
import { Card, PageHeader } from "@/components/ui/card";
import { Chip, Empty } from "@/components/ui/states";
import { DataTable } from "@/components/ui/table";
import type { Money } from "@/core/money";
import { runQuery } from "@/core/operations";
import { listOrders } from "@/modules/orders";
import { managerCtx } from "../../../page-context";

export const metadata: Metadata = { title: "Purchase orders" };

interface Order {
  id: string;
  number: number;
  supplier: { id: string; name: string };
  orderedOn: string;
  expectedOn: string | null;
  status: string;
  total: Money;
  lineCount: number;
  percentReceived: number;
}

export default async function OrdersPage() {
  const ctx = await managerCtx();
  const orders = (await runQuery(ctx, listOrders, { limit: 100 })) as Order[];
  const open = orders.filter((o) => ["draft", "approved", "sent", "partial"].includes(o.status));
  const settled = orders.filter((o) => ["received", "closed", "voided"].includes(o.status));
  return (
    <Page>
      <PageHeader title="Purchase orders" note="Plans to buy. Stock doesn't change until the goods arrive.">
        <OpenEntry entry={{ kind: "order" }} variant="primary" icon="plus">New order</OpenEntry>
      </PageHeader>
      <SupplierTabs current="orders" />
      <div className="grid gap-4">
        <Card title={`Open (${open.length})`} flush order={1}>
          {open.length === 0 ? (
            <Empty icon="briefcase" title="No open orders" action={<OpenEntry entry={{ kind: "order" }}>+ New order</OpenEntry>}>Draft one to plan what to buy; stock changes only when it arrives.</Empty>
          ) : (
            <Table rows={open} />
          )}
        </Card>
        {settled.length > 0 && (
          <Card title={`Closed (${settled.length})`} flush order={2}>
            <Table rows={settled} />
          </Card>
        )}
      </div>
    </Page>
  );
}

function Status({ status, percent }: { status: string; percent: number }) {
  if (status === "voided") return <Chip tone="danger">Voided</Chip>;
  if (status === "received") return <Chip tone="ok">Received</Chip>;
  if (status === "partial") return <Chip tone="brand">{percent}% received</Chip>;
  if (status === "sent") return <Chip tone="brand">Sent</Chip>;
  if (status === "approved") return <Chip tone="brand">Released</Chip>;
  if (status === "closed") return <Chip tone="neutral">Closed</Chip>;
  return <Chip tone="neutral">Draft</Chip>;
}

function Table({ rows }: { rows: Order[] }) {
  return (
    <DataTable
      label="Orders"
      rows={rows}
      columns={[
        { header: "PO", cell: (row) => <Link href={`/suppliers/orders/${row.id}`} className="font-medium hover:text-brand hover:underline">#{row.number}</Link> },
        { header: "Supplier", grow: true, cell: (row) => <Link href={`/suppliers/${row.supplier.id}`} className="hover:text-brand hover:underline">{row.supplier.name}</Link> },
        { header: "Ordered", cell: (row) => fullDate(row.orderedOn) },
        { header: "Expected", cell: (row) => row.expectedOn ? fullDate(row.expectedOn) : "—" },
        { header: "Status", cell: (row) => <Status status={row.status} percent={row.percentReceived} /> },
        { header: "Total", align: "right", cell: (row) => <span className="font-semibold tabular-nums">{row.total.display}</span> },
      ]}
      mobile={(row) => (
        <Link href={`/suppliers/orders/${row.id}`} className="block space-y-1">
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate font-medium">PO #{row.number} · {row.supplier.name}</span>
            <span className="figures font-semibold">{row.total.display}</span>
          </div>
          <div className="flex items-baseline justify-between gap-2 text-sm text-muted">
            <span>Ordered {fullDate(row.orderedOn)}</span>
            <Status status={row.status} percent={row.percentReceived} />
          </div>
        </Link>
      )}
    />
  );
}
