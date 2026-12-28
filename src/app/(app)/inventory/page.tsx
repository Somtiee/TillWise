import type { Metadata } from "next";
import { InventoryList, type Product } from "@/components/inventory-list";
import { OpenEntry } from "@/components/entry/open-entry";
import { Page } from "@/components/shell/page";
import { PageHeader } from "@/components/ui/card";
import { hasRole } from "@/core/context";
import { runQuery } from "@/core/operations";
import { listProducts } from "@/modules/inventory";
import { pageCtx } from "../../page-context";

export const metadata: Metadata = { title: "Inventory" };

export default async function InventoryPage({ searchParams }: PageProps<"/inventory">) {
  const ctx = await pageCtx();
  const { q, show } = await searchParams;
  const search = typeof q === "string" ? q : "";
  const products = (await runQuery(ctx, listProducts, { limit: 100 })) as Product[];
  return (
    <Page>
      <PageHeader title="Inventory" note="Stock moves by itself when a sale is recorded. Count a shelf to correct it.">
        {hasRole(ctx.role, "manager") && <OpenEntry entry={{ kind: "product" }} variant="primary" icon="plus">Add product</OpenEntry>}
      </PageHeader>
      <InventoryList key={`${search}|${show}`} products={products} search={search} lowOnly={show === "low"} />
    </Page>
  );
}
