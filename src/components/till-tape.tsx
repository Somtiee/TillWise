import { Mark } from "@/components/brand";
import { Figure } from "@/components/ui/figure";

export interface TapeLine {
  label: string;
  value: string;
  less?: boolean;
  subtotal?: boolean;
}

/** The profit calculation, printed: every figure that makes up the total is on the paper above it. */
export function TillTape({ heading, note, lines, totalLabel, total, footer }: {
  heading: string;
  note: string;
  lines: TapeLine[];
  totalLabel: string;
  total: string;
  footer: string;
}) {
  return (
    <section aria-label={`${heading}: how ${totalLabel.toLowerCase()} adds up`} className="rise relative flex h-full flex-col overflow-hidden rounded-card bg-till px-4 pt-5 pb-7 text-on-till sm:px-6">
      <div className="flex items-center justify-between gap-3 px-1">
        <p className="font-semibold">{heading}</p>
        <Mark className="size-6" />
      </div>
      <div aria-hidden className="mt-4 h-3 rounded-full bg-till-slot shadow-[inset_0_2px_3px_rgb(0_0_0/0.45)]" />
      <div className="-mt-1.5 overflow-hidden px-3">
        <div className="torn animate-[print_1.15s_var(--curve-print)_200ms_backwards] bg-paper px-3.5 pt-6 pb-8 text-paper-ink shadow-[inset_0_10px_10px_-8px_rgb(10_15_60/0.35)] sm:px-5">
          <p className="text-center text-sm text-paper-muted">{note}</p>
          <dl className="mt-4 space-y-2">
            {lines.map((line) => (
              <div key={line.label} className={`flex items-baseline ${line.subtotal ? "border-t border-(--paper-line) pt-2 font-semibold" : ""}`}>
                <dt className={line.less ? "" : "first-letter:uppercase"}>{line.less && <span className="text-paper-muted">less </span>}{line.label}</dt>
                <span aria-hidden className="leader" />
                <dd className="whitespace-nowrap tabular-nums">{line.value}</dd>
              </div>
            ))}
            <div className="@container mt-4! border-t-[3px] border-double border-(--paper-line) pt-4">
              <dt className="font-semibold">{totalLabel}</dt>
              <dd className="mt-0.5"><Figure fit={2.625} value={total} className="leading-tight" /></dd>
            </div>
          </dl>
          <p className="mt-4 text-center text-sm text-paper-muted">{footer}</p>
        </div>
      </div>
    </section>
  );
}
