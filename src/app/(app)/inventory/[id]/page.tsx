import type { Metadata } from "next";
import Link from "next/link";
import { fullDate } from "@/components/charts/format";
import { Papers } from "@/components/documents/papers";
import { OpenEntry } from "@/components/entry/open-entry";
import { type Movement, MovementTable } from "@/components/movement-table";
import { Meter, Picture, StockChip } from "@/components/product-parts";
import { Page } from "@/components/shell/page";
import { Card } from "@/components/ui/card";
import { Back, Facts } from "@/components/ui/facts";
import { Empty } from "@/components/ui/states";
import { hasRole } from "@/core/context";
import { formatAmount, type Money } from "@/core/money";
import { runQuery } from "@/core/operations";
import { getProduct, listStockMovements } from "@/modules/inventory";
import { pageCtx } from "../../../page-context";
import { readOr404 } from "../../../page-query";

export const metadata: Metadata = { title: "Product" };

interface Product {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  categoryId: string | null;
  category: string | null;
  description: string | null;
  unit: string;
  active: boolean;
  price: Money;
  onHand: string;
  reorderLevel: string;
  lowStock: boolean;
  imageId: string | null;
  createdAt: Date;
  updatedAt: Date;
  soldLast30Days: string;
  cost?: Money;
  value?: Money;
}

export default async function ProductPage({ params }: PageProps<"/inventory/[id]">) {
  const ctx = await pageCtx();
  const isManager = hasRole(ctx.role, "manager");
  const { id } = await params;
  const product = await readOr404<Product>(ctx, getProduct, { productId: id });
  const history = (await runQuery(ctx, listStockMovements, { productId: id, pageSize: 10 })) as unknown as { rows: Movement[]; total: number };
  const ref = { id, name: product.name, unit: product.unit, onHand: product.onHand };
  const { currency } = ctx.business;
  const on = (date: Date) => fullDate(new Date(date).toISOString().slice(0, 10));
  return (
    <Page>
      <Back href="/inventory">Inventory</Back>
      <header className="rise mb-5 flex flex-wrap items-center gap-x-5 gap-y-4">
        <Picture id={product.imageId} className="size-20 rounded-card! @2xl:size-24" />
        <div className="min-w-0 flex-1">
          <h1 className="display text-[1.625rem] leading-tight break-words sm:text-3xl">{product.name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-muted">{product.category ?? "No category"} <StockChip stock={product} /></p>
        </div>
        <div className="flex w-full flex-wrap gap-2 @3xl:w-auto">
          {isManager && product.active && <OpenEntry entry={{ kind: "receive", product: ref }} variant="primary" icon="truck">Receive</OpenEntry>}
          {product.active && <OpenEntry entry={{ kind: "count", product: ref }} icon="count">Count</OpenEntry>}
          <OpenEntry entry={{ kind: "loss", product: ref }} icon="out">Write off</OpenEntry>
          {isManager && (
            <OpenEntry
              entry={{
                kind: "product",
                product: { ...ref, sku: product.sku, barcode: product.barcode, categoryId: product.categoryId, description: product.description, reorderLevel: product.reorderLevel, imageId: product.imageId, salePrice: formatAmount(product.price.minor, currency), costPrice: formatAmount(product.cost!.minor, currency) },
              }}
            >
              Edit
            </OpenEntry>
          )}
        </div>
      </header>
      <div className="grid items-start gap-4 @3xl:grid-cols-2">
        <Card title="In stock" order={1}>
          <p><span className="figures text-4xl">{product.onHand}</span> <span className="text-muted">{product.unit}</span></p>
          <div className="mt-3 mb-4"><Meter stock={product} /></div>
          <Facts
            rows={[
              { label: "Reorder at", value: `${product.reorderLevel} ${product.unit}` },
              { label: "Sold in the last 30 days", value: `${product.soldLast30Days} ${product.unit}` },
              product.value && { label: "Worth, at cost", value: product.value.display },
            ]}
          />
        </Card>
        <Card title="Details" order={2}>
          <Facts
            rows={[
              { label: "Sells at", value: `${product.price.display} per ${product.unit}` },
              product.cost && { label: "Average cost", value: product.cost.display },
              product.sku && { label: "Code", value: product.sku },
              product.barcode && { label: "Barcode", value: product.barcode },
              product.description && { label: "Description", value: product.description },
              { label: "Added", value: on(product.createdAt) },
              { label: "Last changed", value: on(product.updatedAt) },
            ]}
          />
          {isManager && (
            <OpenEntry
              size="sm"
              variant="ghost"
              className="mt-3 -ml-3"
              entry={{ kind: "confirm", command: "update_products", input: { productIds: [id], active: !product.active }, title: product.active ? `Stop selling ${product.name}?` : `Sell ${product.name} again?`, note: product.active ? "It leaves the lists you sell from. Its history and any stock stay, and you can bring it back." : "It comes back to the lists you sell from.", label: product.active ? "Make inactive" : "Make active" }}
            >
              {product.active ? "Make inactive" : "Make active"}
            </OpenEntry>
          )}
        </Card>
        <div className="@3xl:col-span-2"><Papers ctx={ctx} order={3} record={{ type: "product", id: product.id, label: product.name }} upload={{ category: "product_record" }} /></div>
        <Card title="Stock history" order={3} flush className="@3xl:col-span-2" action={history.total > history.rows.length && <Link href={`/inventory/movements?product=${id}`} className="font-semibold text-brand hover:underline">See all {history.total}</Link>}>
          {history.rows.length === 0 ? <Empty icon="count" title="No stock recorded yet">Receive a delivery, or count what is on the shelf.</Empty> : <MovementTable rows={history.rows} product={false} isManager={isManager} />}
        </Card>
      </div>
    </Page>
  );
}
