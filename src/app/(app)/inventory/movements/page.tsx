import type { Metadata } from "next";
import { type Movement, MovementTable } from "@/components/movement-table";
import { InventoryTabs } from "@/components/section-tabs";
import { Page } from "@/components/shell/page";
import { Card, PageHeader } from "@/components/ui/card";
import { Empty } from "@/components/ui/states";
import { ExportLink, Pager, UrlFilters, UrlPeriod, UrlSelect } from "@/components/ui/url-filters";
import { hasRole, today } from "@/core/context";
import { runQuery } from "@/core/operations";
import { listProducts, listStockMovements } from "@/modules/inventory";
import { MOVEMENT_LABELS, movementFilters, pageOf } from "../../../filters";
import { pageCtx } from "../../../page-context";
import { PERIODS } from "../../../period";

export const metadata: Metadata = { title: "Stock history" };

export default async function MovementsPage({ searchParams }: PageProps<"/inventory/movements">) {
  const ctx = await pageCtx();
  const params = await searchParams;
  const [found, products] = await Promise.all([
    runQuery(ctx, listStockMovements, { ...movementFilters(params, ctx), page: pageOf(params.page) }) as unknown as Promise<{ rows: Movement[]; total: number; page: number; pageSize: number }>,
    runQuery(ctx, listProducts, { limit: 100 }) as unknown as Promise<{ id: string; name: string }[]>,
  ]);
  const active = ["product", "kind", "period"].filter((name) => params[name]).length;
  return (
    <Page>
      <PageHeader title="Inventory" note="Every change to stock, with its reason and who made it. Entries are never edited or removed.">
        <ExportLink name="stock-movements" />
      </PageHeader>
      <InventoryTabs current="movements" />
      <UrlFilters count={active}>
        <UrlPeriod options={[{ value: "all", label: "All dates" }, ...PERIODS]} fallback="all" today={today(ctx.business.timezone)} />
        <UrlSelect name="product" label="Product" options={[{ value: "", label: "Every product" }, ...products.map((item) => ({ value: item.id, label: item.name }))]} />
        <UrlSelect name="kind" label="What happened" options={[{ value: "", label: "Anything" }, ...Object.entries(MOVEMENT_LABELS).map(([value, label]) => ({ value, label }))]} />
      </UrlFilters>
      <Card flush order={1}>
        {found.rows.length === 0 ? <Empty icon="count" title={active ? "No changes match these filters" : "Stock has not moved yet"} /> : <MovementTable rows={found.rows} isManager={hasRole(ctx.role, "manager")} />}
        <Pager total={found.total} page={found.page} pageSize={found.pageSize} />
      </Card>
    </Page>
  );
}
