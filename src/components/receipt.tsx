import type { ReactNode } from "react";
import { Figure } from "@/components/ui/figure";
import type { Money } from "@/core/money";

export interface ReceiptItem {
  id: string;
  name: string;
  detail: string;
  total: Money;
}
export interface ReceiptLine {
  label: string;
  value: string;
  strong?: boolean;
}

/** Paper that can be printed or shown to a customer. Nothing on it is for the owner's eyes only. */
export function Receipt({ business, address, title, facts, items, lines, total, after, voided, footer }: {
  business: string;
  address: string | null;
  title: string;
  facts: ReceiptLine[];
  items: ReceiptItem[];
  lines: ReceiptLine[];
  total: { label: string; value: string };
  after: ReceiptLine[];
  voided: string | null;
  footer: ReactNode;
}) {
  const row = (line: ReceiptLine) => (
    <div key={line.label} className={`flex items-baseline ${line.strong ? "font-semibold" : ""}`}>
      <dt className="first-letter:uppercase">{line.label}</dt>
      <span aria-hidden className="leader" />
      <dd className="text-right tabular-nums">{line.value}</dd>
    </div>
  );
  return (
    <article aria-label={title} className="receipt torn rise relative bg-paper px-5 pt-7 pb-12 text-paper-ink shadow-card sm:px-8">
      {voided && (
        <p className="mb-5 border-2 border-(--paper-danger) px-3 py-2 text-center font-semibold text-(--paper-danger)">VOIDED<span className="block text-sm font-normal">{voided}</span></p>
      )}
      <header className="text-center">
        <p className="display text-xl">{business}</p>
        {address && <p className="mt-0.5 text-sm whitespace-pre-line text-paper-muted">{address}</p>}
        <h1 className="mt-4 font-semibold">{title}</h1>
      </header>
      <dl className="mt-4 space-y-1 text-sm">{facts.map(row)}</dl>
      <ul className="mt-5 space-y-3 border-t border-dashed border-(--paper-line) pt-4">
        {items.map((item) => (
          <li key={item.id} className="flex items-baseline justify-between gap-4">
            <span className="min-w-0"><span className="block font-medium break-words">{item.name}</span><span className="block text-sm text-paper-muted">{item.detail}</span></span>
            <span className="shrink-0 tabular-nums">{item.total.display}</span>
          </li>
        ))}
      </ul>
      <dl className="mt-4 space-y-1.5 border-t border-dashed border-(--paper-line) pt-4">
        {lines.map(row)}
        <div className="@container flex items-baseline justify-between gap-4 border-t-[3px] border-double border-(--paper-line) pt-3">
          <dt className="font-semibold">{total.label}</dt>
          <dd><Figure value={total.value} className="text-2xl" /></dd>
        </div>
        {after.map(row)}
      </dl>
      <footer className="mt-6 text-center text-sm text-paper-muted">{footer}</footer>
    </article>
  );
}
