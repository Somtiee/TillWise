import type { Metadata } from "next";
import Link from "next/link";
import { Catalogue, type CatalogueProduct } from "@/components/catalogue";
import { OpenEntry } from "@/components/entry/open-entry";
import { InventoryTabs } from "@/components/section-tabs";
import { Page } from "@/components/shell/page";
import { Card, PageHeader } from "@/components/ui/card";
import { Figure } from "@/components/ui/figure";
import { Empty } from "@/components/ui/states";
import { ExportLink, Pager, UrlFilters, UrlSelect } from "@/components/ui/url-filters";
import { hasRole } from "@/core/context";
import type { Money } from "@/core/money";
import { runQuery } from "@/core/operations";
import { listProductCategories, productCatalogue, stockOverview } from "@/modules/inventory";
import { catalogueFilters, pageOf } from "../../filters";
import { pageCtx } from "../../page-context";

export const metadata: Metadata = { title: "Inventory" };

interface Overview { products: number; inactive: number; low: number; out: number; valueAtCost?: Money; valueAtPrice?: Money }

export default async function InventoryPage({ searchParams }: PageProps<"/inventory">) {
  const ctx = await pageCtx();
  const isManager = hasRole(ctx.role, "manager");
  const params = await searchParams;
  const [found, overview, categories] = await Promise.all([
    runQuery(ctx, productCatalogue, { ...catalogueFilters(params), page: pageOf(params.page) }) as unknown as Promise<{ rows: CatalogueProduct[]; total: number; page: number; pageSize: number }>,
    runQuery(ctx, stockOverview, {}) as unknown as Promise<Overview>,
    runQuery(ctx, listProductCategories, {}) as Promise<{ id: string; name: string; products: number }[]>,
  ]);
  const none = overview.products + overview.inactive === 0;
  const tiles = [
    { label: "Products", value: String(overview.products), href: "/inventory" },
    { label: "Running low", value: String(overview.low), href: "/inventory?show=low", warn: overview.low > 0 },
    { label: "Out of stock", value: String(overview.out), href: "/inventory?show=out", warn: overview.out > 0 },
  ];
  return (
    <Page>
      <PageHeader title="Inventory" note="Stock moves by itself when you sell, receive or take goods back. Count a shelf to correct it.">
        {isManager && <OpenEntry entry={{ kind: "product" }} variant="primary" icon="plus">Add product</OpenEntry>}
        {isManager && !none && <OpenEntry entry={{ kind: "receive" }} icon="truck">Receive stock</OpenEntry>}
        {!none && <ExportLink name="products" />}
      </PageHeader>
      <InventoryTabs current="products" />
      {none ? (
        <Card>
          <Empty icon="inventory" title="No products yet" action={isManager && <OpenEntry entry={{ kind: "product" }} variant="primary">Add the first product</OpenEntry>}>
            Add what you sell with its price, cost and what is on the shelf now.
          </Empty>
        </Card>
      ) : (
        <>
          <ul className={`mb-4 grid grid-cols-3 gap-2 @xl:gap-4 ${overview.valueAtCost ? "@3xl:grid-cols-[1fr_1fr_1fr_2fr]" : ""}`}>
            {tiles.map((tile) => (
              <li key={tile.label}>
                <Link href={tile.href} scroll={false} className="press flex h-full flex-col rounded-card border border-line bg-surface px-3.5 py-3 shadow-card hover:border-line-strong @xl:px-4">
                  <span className="text-sm text-muted">{tile.label}</span>
                  <span className={`figures text-2xl ${tile.warn ? "text-warn" : ""}`}>{tile.value}</span>
                </Link>
              </li>
            ))}
            {overview.valueAtCost && (
              <li className="col-span-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-1 rounded-card border border-line bg-surface px-3.5 py-3 shadow-card @xl:px-4 @3xl:col-span-1">
                <span><span className="block text-sm text-muted">Stock at cost</span><Figure value={overview.valueAtCost.display} className="text-2xl" /></span>
                <span className="text-sm text-muted">Sells for {overview.valueAtPrice!.display}</span>
              </li>
            )}
          </ul>
          <UrlFilters search="Name, code or barcode" count={["category", "show", "status"].filter((name) => params[name]).length}>
            <UrlSelect name="category" label="Category" options={[{ value: "", label: "Every category" }, ...categories.map((item) => ({ value: item.id, label: `${item.name} (${item.products})` })), { value: "none", label: "No category" }]} />
            <UrlSelect name="show" label="Stock" options={[{ value: "", label: "Any level" }, { value: "low", label: "At or below reorder level" }, { value: "out", label: "Out of stock" }, { value: "in", label: "In stock" }]} />
            <UrlSelect name="status" label="Status" fallback="active" options={[{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }, { value: "all", label: "Both" }]} />
            <UrlSelect name="sort" label="Sort" fallback="name" options={[{ value: "name", label: "Name" }, { value: "popular", label: "Best selling" }, { value: "stock", label: "Least stock" }, { value: "price", label: "Highest price" }, ...(isManager ? [{ value: "value", label: "Most value" }] : []), { value: "newest", label: "Newest" }]} />
          </UrlFilters>
          <Card flush order={1}>
            {found.rows.length === 0 ? <Empty icon="search" title={params.show === "low" && !params.q ? "Nothing is running low" : "No product matches these filters"} /> : <Catalogue rows={found.rows} categories={categories} />}
            <Pager total={found.total} page={found.page} pageSize={found.pageSize} />
          </Card>
        </>
      )}
    </Page>
  );
}
