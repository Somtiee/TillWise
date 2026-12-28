import type { ReactNode } from "react";

/** Standard dashboard surface. `order` staggers its entrance. */
export function Card({ title, action, children, className = "", flush = false, order = 0 }: {
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Lets lists and tables run to the card's edges. */
  flush?: boolean;
  order?: number;
}) {
  return (
    <section style={{ "--i": order } as React.CSSProperties} className={`rise min-w-0 rounded-card border border-line bg-surface shadow-card ${className}`}>
      {title && (
        <header className="flex min-h-14 items-center justify-between gap-3 px-4 pt-3 pb-1 sm:px-5">
          <h2 className="text-[1.0625rem] font-semibold">{title}</h2>
          {action}
        </header>
      )}
      <div className={flush ? "" : `px-4 pb-4 sm:px-5 sm:pb-5 ${title ? "pt-2" : "pt-4 sm:pt-5"}`}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, note, children }: { title: string; note?: ReactNode; children?: ReactNode }) {
  return (
    <header className="rise mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3 sm:mb-6">
      <div className="min-w-0">
        <h1 className="display text-[1.625rem] leading-tight sm:text-3xl">{title}</h1>
        {note && <p className="mt-1 max-w-[65ch] text-pretty text-muted">{note}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </header>
  );
}
