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
import { listPurchases, listSuppliers } from "@/modules/suppliers";
import { managerCtx } from "../../page-context";

export const metadata: Metadata = { title: "Suppliers" };

interface Supplier { id: string; name: string; phone: string | null; weOwe: Money }
interface Purchase { id: string; number: number; date: string; supplier: string | null; reference: string | null; total: Money; owed: Money; status: string }

const Pay = ({ supplier }: { supplier: Supplier }) =>
  supplier.weOwe.minor > 0 && <OpenEntry size="sm" entry={{ kind: "pay_supplier", supplier: { id: supplier.id, name: supplier.name, owed: supplier.weOwe.display } }}>Pay</OpenEntry>;
const Owed = ({ supplier }: { supplier: Supplier }) =>
  supplier.weOwe.minor > 0 ? <span className="figures">{supplier.weOwe.display}</span> : <span className="text-muted">{supplier.weOwe.minor < 0 ? `${supplier.weOwe.display.replace("-", "")} in advance` : "Settled"}</span>;
const Status = ({ row }: { row: Purchase }) => (row.status === "voided" ? <Chip tone="danger">Voided</Chip> : row.owed.minor > 0 ? <Chip tone="warn">{row.owed.display} owed</Chip> : <Chip tone="ok" icon="check">Paid</Chip>);

export default async function SuppliersPage() {
  const ctx = await managerCtx();
  const [suppliers, purchases] = await Promise.all([
    runQuery(ctx, listSuppliers, { limit: 100 }) as unknown as Promise<Supplier[]>,
    runQuery(ctx, listPurchases, { limit: 50 }) as unknown as Promise<Purchase[]>,
  ]);
  return (
    <Page>
      <PageHeader title="Suppliers" note="Who you buy from, what has arrived and what you still owe them.">
        <OpenEntry entry={{ kind: "receive" }} variant="primary" icon="truck">Receive stock</OpenEntry>
        <OpenEntry entry={{ kind: "order" }} icon="briefcase">New order</OpenEntry>
        <OpenEntry entry={{ kind: "supplier" }} icon="plus">Add supplier</OpenEntry>
      </PageHeader>
      <SupplierTabs current="directory" />
      <div className="grid items-start gap-4 @5xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Card title="Who you buy from" flush order={1}>
          {suppliers.length === 0 ? (
            <Empty icon="suppliers" title="No suppliers yet" action={<OpenEntry entry={{ kind: "supplier" }}>Add a supplier</OpenEntry>}>Add anyone you buy from on credit, so you always know what you owe.</Empty>
          ) : (
            <ul className="divide-y divide-line">
              {suppliers.map((supplier) => (
                <li key={supplier.id} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
                  <span className="min-w-0">
                    <Link href={`/suppliers/${supplier.id}`} className="block truncate py-0.5 font-medium hover:text-brand hover:underline">{supplier.name}</Link>
                    {supplier.phone && <a href={`tel:${supplier.phone.replace(/[^\d+]/g, "")}`} className="block py-0.5 text-sm text-muted hover:text-brand">{supplier.phone}</a>}
                  </span>
                  <span className="flex shrink-0 items-center gap-3"><Owed supplier={supplier} /><Pay supplier={supplier} /></span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Deliveries" flush order={2}>
          {purchases.length === 0 ? (
            <Empty icon="truck" title="Nothing received yet">When goods arrive, receive them here. Stock, average cost and what you owe all update together.</Empty>
          ) : (
            <DataTable
              label="Deliveries"
              rows={purchases}
              columns={[
                { header: "Delivery", cell: (row) => <Link href={`/transactions/purchases/${row.id}`} className="font-medium hover:text-brand hover:underline">{row.number}{row.reference && `, ${row.reference}`}</Link> },
                { header: "Date", cell: (row) => fullDate(row.date) },
                { header: "Supplier", cell: (row) => row.supplier ?? <span className="text-muted">Not recorded</span> },
                { header: "Status", cell: (row) => <Status row={row} /> },
                { header: "Total", align: "right", cell: (row) => <span className={row.status === "voided" ? "text-muted line-through" : "font-semibold"}>{row.total.display}</span> },
              ]}
              mobile={(row) => (
                <Link href={`/transactions/purchases/${row.id}`} className="flex items-center justify-between gap-3">
                  <span className="min-w-0"><span className="block truncate font-medium">{row.supplier ?? "Supplier not recorded"}</span><span className="block text-sm text-muted">Delivery {row.number}, {fullDate(row.date)}</span></span>
                  <span className="shrink-0 text-right"><span className="figures block">{row.total.display}</span><Status row={row} /></span>
                </Link>
              )}
            />
          )}
        </Card>
      </div>
    </Page>
  );
}
