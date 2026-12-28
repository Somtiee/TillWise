import type { Metadata } from "next";
import { type Customer, CustomerList } from "@/components/customer-list";
import { OpenEntry } from "@/components/entry/open-entry";
import { CustomerTabs } from "@/components/section-tabs";
import { Page } from "@/components/shell/page";
import { PageHeader } from "@/components/ui/card";
import { runQuery } from "@/core/operations";
import { listCustomers } from "@/modules/customers";
import { pageCtx } from "../../page-context";

export const metadata: Metadata = { title: "Customers" };

export default async function CustomersPage({ searchParams }: PageProps<"/customers">) {
  const ctx = await pageCtx();
  const { q, show } = await searchParams;
  const search = typeof q === "string" ? q : "";
  const customers = (await runQuery(ctx, listCustomers, { limit: 100 })) as Customer[];
  return (
    <Page>
      <PageHeader title="Customers" note="What each person owes is worked out from their sales and payments.">
        <OpenEntry entry={{ kind: "customer" }} variant="primary" icon="plus">Add customer</OpenEntry>
      </PageHeader>
      <CustomerTabs current="directory" />
      <CustomerList key={`${search}|${show}`} customers={customers} search={search} owingOnly={show === "owing"} />
    </Page>
  );
}
