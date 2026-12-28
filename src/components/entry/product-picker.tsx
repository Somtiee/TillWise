"use client";

import { AnimatePresence, motion } from "motion/react";
import { type ReactNode, useDeferredValue, useState } from "react";
import { query } from "@/client/api";
import { Icon } from "@/components/icons";
import { CONTROL } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/states";
import { formatQuantity, type Money, parseQuantity } from "@/core/money";
import { isQuantity } from "./parts";
import { useQuery } from "./use-entry";

export interface PickProduct {
  id: string;
  name: string;
  unit: string;
  onHand: string;
  price: Money;
  /** Managers and owners only. */
  cost?: Money;
}

export interface PickedLine {
  product: PickProduct;
  quantity: string;
  /** The price or the cost of one, as typed. */
  amount: string;
}

/**
 * The product keys of a till: tap one to put it on the entry, tap again for another. The best sellers come first.
 * A barcode scanner types the code and presses Enter, which adds the match.
 */
export function ProductKeys({ lines, onPick }: { lines: readonly PickedLine[]; onPick: (product: PickProduct) => void }) {
  const [text, setText] = useState("");
  const search = useDeferredValue(text.trim());
  const { data, error } = useQuery<{ rows: PickProduct[]; total: number }>("product_catalogue", { search: search || undefined, sort: "popular", pageSize: 24 });
  /** Looks the text up again instead of using the list on screen: a scanner presses Enter before the list catches up. */
  async function addFirst(term: string) {
    if (!term) return;
    const { rows } = await query<{ rows: PickProduct[] }>("product_catalogue", { search: term, sort: "popular", pageSize: 1 }).catch(() => ({ rows: [] }));
    if (!rows[0]) return;
    onPick(rows[0]);
    setText("");
  }
  const count = (id: string) => lines.find((line) => line.product.id === id)?.quantity;
  return (
    <div>
      <label className="relative block">
        <span className="sr-only">Find a product or scan its barcode</span>
        <Icon name="search" className="pointer-events-none absolute top-3 left-3 size-5 text-muted" />
        <input
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            addFirst(text.trim());
          }}
          placeholder="Find a product or scan its barcode"
          autoComplete="off"
          enterKeyHint="done"
          className={`${CONTROL} pl-10!`}
        />
      </label>
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
      {!data ? (
        !error && <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">{[0, 1, 2, 3, 4, 5].map((key) => <Skeleton key={key} className="h-[4.25rem] rounded-control!" />)}</div>
      ) : data.rows.length === 0 ? (
        <p className="mt-2 rounded-control bg-sunken px-3 py-3 text-sm text-muted">{search ? `No active product matches “${search}”.` : "Add a product first, so its price and stock are known."}</p>
      ) : (
        <ul aria-label="Products" className="mt-2 grid max-h-[13.75rem] grid-cols-2 gap-2 overflow-y-auto overscroll-contain rounded-control sm:grid-cols-3">
          {data.rows.map((product) => {
            const picked = count(product.id);
            return (
              <li key={product.id}>
                <button
                  type="button"
                  onClick={() => onPick(product)}
                  className={`press relative flex h-full min-h-[4.25rem] w-full flex-col justify-between rounded-control border px-3 py-2 text-left ${picked ? "border-brand bg-brand-soft" : "border-line bg-surface hover:border-line-strong"}`}
                >
                  <span className={`line-clamp-2 text-sm leading-tight font-semibold ${picked ? "pr-7" : ""}`}>{product.name}</span>
                  <span className="mt-1 text-xs text-muted">{product.price.display.replace(/\.00$/, "")}, {product.onHand} left</span>
                  {picked && <span key={picked} className="absolute top-1.5 right-1.5 min-w-6 animate-[pop-in_220ms_var(--curve-out)] rounded-md bg-brand px-1.5 text-center text-xs leading-6 font-bold text-on-brand">{picked}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {data && data.total > data.rows.length && <p className="mt-1.5 text-xs text-muted">{data.rows.length} of {data.total} shown. Type to find the rest.</p>}
    </div>
  );
}

/** Adds one more of a product, or puts it on the entry. */
export function addTo(lines: readonly PickedLine[], product: PickProduct, amount: string): PickedLine[] {
  const at = lines.findIndex((line) => line.product.id === product.id);
  if (at < 0) return [...lines, { product, quantity: "1", amount }];
  return lines.map((line, index) => (index === at ? { ...line, quantity: isQuantity(line.quantity) ? formatQuantity(parseQuantity(line.quantity) + 1000) : "1" } : line));
}

const step = "press flex size-11 shrink-0 items-center justify-center rounded-control border border-line bg-surface hover:border-line-strong";

/** What has been picked, with its quantity and price ready to change. */
export function PickedLines({ lines, onLines, amountLabel, total, warn }: {
  lines: readonly PickedLine[];
  onLines: (lines: PickedLine[]) => void;
  amountLabel: string;
  total: (line: PickedLine) => string;
  warn?: (line: PickedLine) => ReactNode;
}) {
  const change = (id: string, fields: Partial<PickedLine>) => onLines(lines.map((line) => (line.product.id === id ? { ...line, ...fields } : line)));
  const remove = (id: string) => onLines(lines.filter((line) => line.product.id !== id));
  if (!lines.length) return null;
  return (
    <ul aria-label="On this entry" className="rounded-control border border-line px-3">
      <AnimatePresence initial={false}>
        {lines.map((line) => {
          const { product } = line;
          const last = !isQuantity(line.quantity) || parseQuantity(line.quantity) <= 1000;
          return (
            <motion.li key={product.id} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }} className="overflow-hidden border-line not-first:border-t">
              <div className="py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 font-semibold break-words">{product.name}</span>
                  <span className="figures shrink-0">{total(line)}</span>
                </div>
                <div className="mt-2 flex items-center gap-1.5">
                  <button type="button" aria-label={last ? `Remove ${product.name}` : `One less ${product.name}`} className={step} onClick={() => (last ? remove(product.id) : change(product.id, { quantity: formatQuantity(parseQuantity(line.quantity) - 1000) }))}>
                    {last ? <Icon name="close" className="size-4" /> : <span aria-hidden className="h-0.5 w-3.5 bg-current" />}
                  </button>
                  <input aria-label={`Quantity of ${product.name} (${product.unit})`} inputMode="decimal" autoComplete="off" required value={line.quantity} onFocus={(event) => event.target.select()} onChange={(event) => change(product.id, { quantity: event.target.value.replace(/[^\d.]/g, "") })} className={`${CONTROL} w-16! px-1! text-center font-semibold tabular-nums`} />
                  <button type="button" aria-label={`One more ${product.name}`} className={step} onClick={() => onLines(addTo(lines, product, line.amount))}><Icon name="plus" className="size-4" /></button>
                  <span aria-hidden className="px-0.5 text-muted">×</span>
                  <input aria-label={`${amountLabel} of ${product.name}`} inputMode="decimal" autoComplete="off" required value={line.amount} onFocus={(event) => event.target.select()} onChange={(event) => change(product.id, { amount: event.target.value.replace(/[^\d.]/g, "") })} className={`${CONTROL} flex-1 text-right tabular-nums`} />
                </div>
                {warn?.(line)}
              </div>
            </motion.li>
          );
        })}
      </AnimatePresence>
    </ul>
  );
}
