import type { CSSProperties } from "react";
import { OpenEntry } from "@/components/entry/open-entry";
import { Icon } from "@/components/icons";
import type { Entry } from "@/components/shell/ui-state";

export interface Started {
  hasProduct: boolean;
  hasSale: boolean;
  hasExpense: boolean;
}

const STEPS: { key: keyof Started; label: string; hint: string; button: string; entry: Entry }[] = [
  { key: "hasProduct", label: "Add a product", hint: "Its price, cost and how many you have.", button: "Add product", entry: { kind: "product" } },
  { key: "hasSale", label: "Record a sale", hint: "Stock, balances and profit move with it.", button: "Record sale", entry: { kind: "sale" } },
  { key: "hasExpense", label: "Add an expense", hint: "So the profit you see is what you keep.", button: "Add expense", entry: { kind: "expense" } },
];

/**
 * The first three entries of a new business, as a perforated strip. Each step is ticked from the records
 * themselves, and the strip goes for good once all three exist.
 */
export function GettingStarted({ status }: { status: Started }) {
  const next = STEPS.findIndex((step) => !status[step.key]);
  if (next < 0) return null;
  return (
    <section aria-labelledby="getting-started" className="rise mb-4 rounded-card border border-line bg-surface shadow-card">
      <h2 id="getting-started" className="px-4 pt-4 text-[1.0625rem] font-semibold sm:px-5">Three entries and the overview fills itself in</h2>
      <ol className="grid @3xl:grid-cols-3">
        {STEPS.map((step, index) => {
          const done = status[step.key];
          return (
            <li key={step.key} style={{ "--i": index + 1 } as CSSProperties} className="rise flex items-start gap-3.5 border-line-strong/40 px-4 py-4 not-first:border-t-2 not-first:border-dashed sm:px-5 @3xl:not-first:border-t-0 @3xl:not-first:border-l-2">
              <span aria-hidden className={`display flex size-9 shrink-0 items-center justify-center rounded-lg ${done ? "bg-ok-soft text-ok" : index === next ? "bg-brand text-on-brand" : "bg-sunken text-muted"}`}>
                {done ? <Icon name="check" /> : index + 1}
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="font-semibold">{step.label}{done && <span className="sr-only"> (done)</span>}</h3>
                <p className="text-sm text-muted">{step.hint}</p>
                {index === next && <OpenEntry entry={step.entry} variant="primary" size="sm" className="mt-3">{step.button}</OpenEntry>}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
