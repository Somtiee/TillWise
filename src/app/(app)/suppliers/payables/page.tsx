import type { Metadata } from "next";
import { OpenEntry } from "@/components/entry/open-entry";
import { type Aged, AgedDebts } from "@/components/procurement";
import { SupplierTabs } from "@/components/section-tabs";
import { Page } from "@/components/shell/page";
import { PageHeader } from "@/components/ui/card";
import { runQuery } from "@/core/operations";
import { supplierPayables } from "@/modules/suppliers";
import { managerCtx } from "../../../page-context";

export const metadata: Metadata = { title: "Payables" };

type Payables = Aged<{ purchaseId: string; number: number; reference: string | null; supplier: { id: string; name: string; owes: string } }>;

export default async function PayablesPage() {
  const payables = (await runQuery(await managerCtx(), supplierPayables, {})) as Payables;
  return (
    <Page>
      <PageHeader title="What you owe suppliers" note="Goods that arrived and are not fully paid for. Orders still on their way are not owed yet." />
      <SupplierTabs current="payables" />
      <AgedDebts
        data={payables}
        title="Unpaid bills"
        empty="Every supplier is paid."
        party={(row) => ({ header: "Supplier", name: row.supplier.name, href: `/suppliers/${row.supplier.id}` })}
        record={(row) => ({ header: "Bill", label: row.reference ? `Invoice ${row.reference}` : `Delivery ${row.number}`, href: `/transactions/purchases/${row.purchaseId}`, id: row.purchaseId })}
        action={(row) => <OpenEntry size="sm" entry={{ kind: "pay_supplier", supplier: { id: row.supplier.id, name: row.supplier.name, owed: row.supplier.owes } }}>Pay</OpenEntry>}
      />
    </Page>
  );
}
