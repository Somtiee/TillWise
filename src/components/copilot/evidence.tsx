"use client";

import Link from "next/link";
import type { CSSProperties } from "react";
import { type EvidenceCard, showPeriod } from "@/agent/shown";
import { Icon } from "@/components/icons";

const TONE = { warn: "text-warn", danger: "text-danger", ok: "text-ok" } as const;

/** What an answer rests on, set out like a till slip. Every figure was formatted by the server from the records. */
export function Evidence({ card, business }: { card: EvidenceCard; business: string }) {
  const { figures = [], rows = [], table } = card;
  return (
    <section aria-label={card.title} className="@container overflow-hidden rounded-card border border-line bg-surface">
      <header className="px-3.5 pt-3 pb-2">
        <h3 className="font-semibold break-words">{card.title}</h3>
        <p className="text-xs text-muted">{card.period ? showPeriod(card.period) : "As things stand now"} · {business}</p>
      </header>
      {figures.length > 0 && (
        <dl className="border-t border-dashed border-line px-3.5 py-2.5">
          {figures.map((figure) => (
            <div key={figure.label} className="py-0.5">
              <div className="flex items-baseline">
                <dt className={figure.strong ? "font-semibold" : "text-muted"}>{figure.label}</dt>
                <span aria-hidden className="leader" />
                <dd className={`text-right break-words ${figure.strong ? "figures text-[1.0625rem]" : "tabular-nums"}`}>{figure.value}</dd>
              </div>
              {figure.note && <p className="text-right text-xs text-muted">{figure.note}</p>}
            </div>
          ))}
        </dl>
      )}
      {rows.length > 0 && (
        <ul className="divide-y divide-line border-t border-line">
          {rows.map((row, index) => {
            const inside = (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{row.label}</span>
                  {row.detail && <span className={`block text-sm break-words ${row.tone ? TONE[row.tone] : "text-muted"}`}>{row.detail}</span>}
                  {row.quote && <q className="mt-1 mb-0.5 block border-l-2 border-line-strong pl-2.5 text-sm break-words">{row.quote}</q>}
                </span>
                {row.value && <span className="shrink-0 text-right font-medium tabular-nums">{row.value}</span>}
                {row.href && <Icon name="right" className="size-4 shrink-0 text-muted" />}
              </>
            );
            const look = "flex min-h-11 items-center gap-3 px-3.5 py-2";
            return <li key={index}>{row.href ? <Link href={row.href} className={`${look} hover:bg-sunken`}>{inside}</Link> : <div className={look}>{inside}</div>}</li>;
          })}
        </ul>
      )}
      {/* Too narrow for a column of names: each name goes on a line of its own, above its values. The roles keep it a table. */}
      {table && table.rows.length > 0 && (
        <table role="table" aria-label={card.title} style={{ "--columns": table.columns.length - 1 } as CSSProperties} className="block w-full border-t border-line text-sm @lg:table">
          <thead role="rowgroup" className="block @lg:table-header-group">
            <tr role="row" className="grid grid-cols-[repeat(var(--columns),minmax(0,1fr))] gap-x-3 px-3.5 py-2 @lg:table-row">
              {table.columns.map((column, index) => <th key={index} role="columnheader" scope="col" className={`align-bottom text-xs font-medium break-words text-muted @lg:px-3 @lg:py-2 @lg:text-sm @lg:first:pl-3.5 @lg:last:pr-3.5 ${index ? "text-right" : "sr-only text-left @lg:not-sr-only"}`}>{column}</th>)}
            </tr>
          </thead>
          <tbody role="rowgroup" className="block divide-y divide-line border-t border-line @lg:table-row-group">
            {table.rows.map((row, at) => (
              <tr key={at} role="row" className={`grid grid-cols-[repeat(var(--columns),minmax(0,1fr))] gap-x-3 px-3.5 py-2 @lg:table-row ${row.mark ? "font-semibold" : ""}`}>
                {row.cells.map((cell, index) =>
                  index ? (
                    <td key={index} role="cell" className="text-right align-top text-[0.8125rem] break-words tabular-nums @lg:px-3 @lg:py-2 @lg:text-sm @lg:last:pr-3.5">{cell}</td>
                  ) : (
                    <th key={index} role="rowheader" scope="row" className="col-span-full text-left align-top font-[inherit] text-muted @lg:py-2 @lg:pr-3 @lg:pl-3.5">{cell}</th>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {card.empty && !rows.length && !table?.rows.length && <p className="border-t border-line px-3.5 py-3 text-muted">{card.empty}</p>}
      {(card.notes?.length || card.more || card.link) && (
        <footer className="space-y-1.5 border-t border-line px-3.5 py-2.5 text-sm text-muted">
          {card.more && <p>And {card.more} more.</p>}
          {card.notes?.map((note) => <p key={note} className="text-pretty">{note}</p>)}
          {card.link && <Link href={card.link.href} className="-my-1 inline-flex min-h-9 items-center gap-1 font-semibold text-brand hover:underline pointer-coarse:min-h-11">{card.link.label}<Icon name="right" className="size-4" /></Link>}
        </footer>
      )}
    </section>
  );
}
