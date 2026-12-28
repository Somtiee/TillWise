import { Icon } from "@/components/icons";
import { Chip } from "@/components/ui/states";

export interface Stock {
  onHand: string;
  reorderLevel: string;
  lowStock: boolean;
  active?: boolean;
}

export const isOut = (stock: Stock) => Number(stock.onHand) <= 0;

/** Stock on hand against the level that means "buy more". The notch is the reorder level. */
export function Meter({ stock }: { stock: Stock }) {
  const onHand = Number(stock.onHand);
  const reorder = Number(stock.reorderLevel);
  const full = Math.max(onHand, reorder * 3, 1);
  return (
    <div aria-hidden className={`relative h-2.5 rounded-r-[4px] ${stock.lowStock ? "bg-warn-soft" : "bg-brand-soft"}`}>
      <div className={`grow-x h-full rounded-r-[4px] ${stock.lowStock ? "bg-warn" : "bg-brand"}`} style={{ width: `${Math.max(0, (onHand / full) * 100)}%` }} />
      {reorder > 0 && <span className="absolute -inset-y-1 w-0.5 bg-ink" style={{ left: `${(reorder / full) * 100}%` }} />}
    </div>
  );
}

export function StockChip({ stock }: { stock: Stock }) {
  if (stock.active === false) return <Chip>Inactive</Chip>;
  if (isOut(stock)) return <Chip tone="danger" icon="alert">{Number(stock.onHand) < 0 ? "Below zero" : "Out of stock"}</Chip>;
  if (stock.lowStock) return <Chip tone="warn" icon="alert">Low</Chip>;
  return null;
}

/** The product's picture, or a plain box when it has none. */
export function Picture({ id, className = "size-11" }: { id: string | null; className?: string }) {
  return (
    <span className={`flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-brand-soft text-brand ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element -- small, private and already sized */}
      {id ? <img src={`/api/products/images/${id}`} alt="" loading="lazy" className="size-full object-cover" /> : <Icon name="box" className="size-[45%]" />}
    </span>
  );
}
