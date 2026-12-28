import type { Metadata } from "next";
import { OpenEntry } from "@/components/entry/open-entry";
import { type Aged, AgedDebts } from "@/components/procurement";
import { CustomerTabs } from "@/components/section-tabs";
import { Page } from "@/components/shell/page";
import { PageHeader } from "@/components/ui/card";
import { runQuery } from "@/core/operations";
import { customerDebts } from "@/modules/customers";
import { managerCtx } from "../../../page-context";

export const metadata: Metadata = { title: "Customer debts" };

type Debts = Aged<{ saleId: string; number: number; customer: { id: string; name: string } }>;

export default async function DebtsPage() {
  const debts = (await runQuery(await managerCtx(), customerDebts, {})) as Debts;
  return (
    <Page>
      <PageHeader title="Customer debts" note="Every sale not fully paid. A sale is late once the customer's payment terms have passed." />
      <CustomerTabs current="debts" />
      <AgedDebts
        data={debts}
        title="Unpaid sales"
        empty="Every customer is settled up."
        party={(row) => ({ header: "Customer", name: row.customer.name, href: `/customers/${row.customer.id}` })}
        record={(row) => ({ header: "Sale", label: `Sale ${row.number}`, href: `/transactions/sales/${row.saleId}`, id: row.saleId })}
        action={(row) => <OpenEntry size="sm" entry={{ kind: "sale_payment", sale: { id: row.saleId, number: row.number, owed: row.owed.display } }}>Record payment</OpenEntry>}
      />
    </Page>
  );
}
