"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { command } from "@/client/api";
import { Meter, Picture, StockChip } from "@/components/product-parts";
import { useUi } from "@/components/shell/ui-state";
import { Button, IconButton } from "@/components/ui/button";
import { CONTROL } from "@/components/ui/field";
import type { Money } from "@/core/money";

export interface CatalogueProduct {
  id: string;
  name: string;
  sku: string | null;
  category: string | null;
  unit: string;
  active: boolean;
  price: Money;
  onHand: string;
  reorderLevel: string;
  lowStock: boolean;
  imageId: string | null;
  value?: Money;
}

const box = "size-5 cursor-pointer accent-(--brand)";

/** The product list. Managers can pick several rows and change them together. */
export function Catalogue({ rows, categories }: { rows: CatalogueProduct[]; categories: { id: string; name: string }[] }) {
  const { session } = useUi();
  const router = useRouter();
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  // Filtering or paging can take a picked row away. Only what is on screen counts.
  const chosen = picked.filter((id) => rows.some((row) => row.id === id));
  const toggle = (id: string) => setPicked(chosen.includes(id) ? chosen.filter((item) => item !== id) : [...chosen, id]);
  const all = chosen.length === rows.length;
  const pickBox = (row: CatalogueProduct) => session.isManager && <input type="checkbox" aria-label={`Select ${row.name}`} checked={chosen.includes(row.id)} onChange={() => toggle(row.id)} className={box} />;

  async function change(fields: { active?: boolean; categoryId?: string | null }) {
    setBusy(true);
    try {
      const outcome = await command("update_products", { productIds: chosen, ...fields }, crypto.randomUUID());
      toast.success("Changed", { description: outcome.summary });
      setPicked([]);
      router.refresh();
    } catch (failure) {
      toast.error((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <ul aria-label="Products" className="divide-y divide-line @3xl:hidden">
        {rows.map((row) => (
          <li key={row.id} className="flex items-center gap-1 pr-4 hover:bg-page">
            {session.isManager && <label className="flex size-11 shrink-0 cursor-pointer items-center justify-center">{pickBox(row)}</label>}
            <Link href={`/inventory/${row.id}`} className={`flex min-w-0 flex-1 items-center gap-3 py-3 ${session.isManager ? "" : "pl-4"}`}>
              <Picture id={row.imageId} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{row.name}</span>
                <span className="block text-sm text-muted">{row.price.display} per {row.unit}</span>
              </span>
              <span className="shrink-0 text-right">
                <span className="figures block">{row.onHand}</span>
                <StockChip stock={row} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <table aria-label="Products" className="hidden w-full @3xl:table">
        <thead>
          <tr className="border-b border-line text-left text-sm text-muted">
            {session.isManager && <th scope="col" className="w-12 pl-5"><input type="checkbox" aria-label="Select every product on this page" checked={all} onChange={() => setPicked(all ? [] : rows.map((row) => row.id))} className={box} /></th>}
            <th scope="col" className="px-3 py-2.5 font-medium">Product</th>
            <th scope="col" className="px-3 py-2.5 font-medium">Category</th>
            <th scope="col" className="px-3 py-2.5 text-right font-medium">Price</th>
            <th scope="col" className="w-56 px-3 py-2.5 font-medium">In stock</th>
            {session.isManager && <th scope="col" className="py-2.5 pr-5 pl-3 text-right font-medium">Value at cost</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className={`border-b border-line transition-colors last:border-0 ${chosen.includes(row.id) ? "bg-brand-soft/50" : "hover:bg-page"}`}>
              {session.isManager && <td className="pl-5">{pickBox(row)}</td>}
              <td className="px-3 py-2.5">
                <Link href={`/inventory/${row.id}`} className="group flex items-center gap-3">
                  <Picture id={row.imageId} className="size-10" />
                  <span className="min-w-0"><span className="block font-medium group-hover:text-brand group-hover:underline">{row.name}</span>{row.sku && <span className="block text-sm text-muted">{row.sku}</span>}</span>
                </Link>
              </td>
              <td className="px-3 py-2.5 text-muted">{row.category ?? ""}</td>
              <td className="px-3 py-2.5 text-right tabular-nums">{row.price.display}</td>
              <td className="px-3 py-2.5">
                <span className="mb-1.5 flex items-center justify-between gap-2"><span className="tabular-nums"><span className="font-semibold">{row.onHand}</span> <span className="text-muted">{row.unit}</span></span><StockChip stock={row} /></span>
                <Meter stock={row} />
              </td>
              {session.isManager && <td className="py-2.5 pr-5 pl-3 text-right tabular-nums">{row.value?.display}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      <AnimatePresence>
        {chosen.length > 0 && (
          <motion.div
            role="region"
            aria-label="Change the selected products"
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0, transition: { duration: 0.15 } }}
            transition={{ type: "spring", stiffness: 420, damping: 36 }}
            className="sticky bottom-[calc(var(--tabbar)+0.75rem+env(safe-area-inset-bottom))] z-10 mx-3 mb-3 flex flex-wrap items-center gap-2 rounded-card border border-line-strong bg-raised p-2 pl-4 shadow-pop lg:bottom-4"
          >
            <span className="mr-auto font-semibold">{chosen.length} selected</span>
            <select aria-label="Move to a category" value="" disabled={busy} onChange={(event) => change({ categoryId: event.target.value === "none" ? null : event.target.value })} className={`${CONTROL} w-auto! max-w-40`}>
              <option value="" disabled>Move to…</option>
              {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
              <option value="none">No category</option>
            </select>
            <Button busy={busy} onClick={() => change({ active: !rows.some((row) => chosen.includes(row.id) && row.active) })}>
              {rows.some((row) => chosen.includes(row.id) && row.active) ? "Make inactive" : "Make active"}
            </Button>
            <IconButton name="close" label="Clear the selection" onClick={() => setPicked([])} />
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
