"use client";

import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { OpenEntry } from "@/components/entry/open-entry";
import { useUi } from "@/components/shell/ui-state";
import { FilterBar } from "@/components/ui/filter-bar";
import { Chip, Empty } from "@/components/ui/states";

export interface Product {
  id: string;
  name: string;
  sku: string | null;
  unit: string;
  price: { display: string };
  onHand: string;
  reorderLevel: string;
  lowStock: boolean;
}

/** Stock on hand against the level that means "buy more". The notch is the reorder level. */
function Meter({ product }: { product: Product }) {
  const onHand = Number(product.onHand);
  const reorder = Number(product.reorderLevel);
  const full = Math.max(onHand, reorder * 3, 1);
  return (
    <div aria-hidden className={`relative h-2.5 ${product.lowStock ? "bg-warn-soft" : "bg-brand-soft"} rounded-r-[4px]`}>
      <div className={`grow-x h-full rounded-r-[4px] ${product.lowStock ? "bg-warn" : "bg-brand"}`} style={{ width: `${Math.max(0, (onHand / full) * 100)}%` }} />
      {reorder > 0 && <span className="absolute -inset-y-1 w-0.5 bg-ink" style={{ left: `${(reorder / full) * 100}%` }} />}
    </div>
  );
}

export function InventoryList({ products, search, lowOnly }: { products: Product[]; search: string; lowOnly: boolean }) {
  const { session } = useUi();
  const [text, setText] = useState(search);
  const [show, setShow] = useState(lowOnly ? "low" : "all");
  const low = products.filter((product) => product.lowStock).length;
  const term = text.trim().toLowerCase();
  const shown = products.filter((product) => (show === "all" || product.lowStock) && `${product.name} ${product.sku ?? ""}`.toLowerCase().includes(term));

  if (products.length === 0) {
    return (
      <Empty icon="inventory" title="No products yet" action={session.isManager && <OpenEntry entry={{ kind: "product" }} variant="primary">Add the first product</OpenEntry>}>
        Add what you sell with its price, cost and what is on the shelf now.
      </Empty>
    );
  }
  return (
    <>
      <FilterBar label="Find a product" text={text} onText={setText} value={show} onValue={setShow} options={[{ value: "all", label: `All ${products.length}` }, { value: "low", label: `Running low ${low}` }]} />
      {shown.length === 0 && <Empty icon="search" title={term ? `No product matches “${text.trim()}”` : "Nothing is running low"} />}
      <ul className="grid gap-3 @xl:grid-cols-2 @xl:gap-4 @4xl:grid-cols-3">
        <AnimatePresence mode="popLayout" initial={false}>
          {shown.map((product) => (
            <motion.li key={product.id} layout="position" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.12 } }} transition={{ type: "spring", stiffness: 420, damping: 38 }} className="flex flex-col rounded-card border border-line bg-surface p-4 shadow-card">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-[1.0625rem] leading-snug font-semibold break-words">{product.name}</h2>
                  <p className="text-sm text-muted">{product.price.display} per {product.unit}</p>
                </div>
                {product.lowStock && <Chip tone="warn" icon="alert">Low</Chip>}
              </div>
              <div className="mt-4 mb-2.5 flex items-baseline justify-between gap-3">
                <p><span className="figures text-2xl">{product.onHand}</span> <span className="text-muted">{product.unit}</span></p>
                <p className="text-sm text-muted">Reorder at {product.reorderLevel}</p>
              </div>
              <Meter product={product} />
              <OpenEntry entry={{ kind: "count", product }} size="sm" icon="count" className="mt-4 self-start">Count</OpenEntry>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
    </>
  );
}
