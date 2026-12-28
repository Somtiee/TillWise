import Link from "next/link";
import type { ReactNode } from "react";
import { sentence } from "@/core/text";

export interface FactRow {
  label: string;
  value: ReactNode;
  href?: string;
}

/** Labels on the left and what is known on the right. */
export function Facts({ rows }: { rows: readonly (FactRow | false | null | undefined | "")[] }) {
  return (
    <dl className="divide-y divide-line">
      {rows.filter((row): row is FactRow => Boolean(row)).map((row) => (
        <div key={row.label} className="flex justify-between gap-6 py-2.5 first:pt-0 last:pb-0">
          <dt className="shrink-0 text-muted">{row.label}</dt>
          <dd className="min-w-0 text-right font-medium break-words">
            {row.href ? <Link href={row.href} className="text-brand hover:underline">{row.value}</Link> : typeof row.value === "string" && row.label === "Method" ? sentence(row.value) : row.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export const Back = ({ href, children }: { href: string; children: ReactNode }) => (
  <Link href={href} transitionTypes={["go-prev"]} className="mb-3 inline-flex min-h-9 items-center gap-1 font-semibold text-muted hover:text-ink print:hidden">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="square" aria-hidden className="size-4 rotate-180"><path d="M9.5 6l6 6-6 6" /></svg>
    {children}
  </Link>
);
