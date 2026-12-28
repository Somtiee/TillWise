"use client";

import { type CSSProperties, useState } from "react";
import { IconButton } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { compactMoney, dayLabel, roundUp } from "./format";

export interface Day {
  date: string;
  cashIn: { minor: number; display: string };
  cashOut: { minor: number; display: string };
}

const RANGES = [
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
] as const;

/** Money in rises from the line and money out hangs below it, on one shared scale. With `period` it shows every day it is given. */
export function CashFlow({ days, currency, period }: { days: Day[]; currency: string; period?: string }) {
  const [range, setRange] = useState<(typeof RANGES)[number]["value"]>("30");
  const [table, setTable] = useState(false);
  const [active, setActive] = useState<number | null>(null);
  const shown = period ? days : days.slice(-Number(range));
  const span = period ?? `the last ${range} days`;
  const top = roundUp(Math.max(...shown.map((day) => day.cashIn.minor)));
  const low = roundUp(Math.max(...shown.map((day) => day.cashOut.minor)));
  // A side with little on it still gets room to be seen, without changing the shared scale.
  const above = Math.max(top, low * 0.25, 1);
  const below = Math.max(low, top * 0.25, 1);
  const zero = (above / (above + below)) * 100;
  const height = (minor: number) => (minor / (above + below)) * 100;
  const day = active === null ? null : shown[active];
  const every = Math.ceil(shown.length / 5);

  function onKey(event: React.KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (event.key === "Escape") setActive(null);
    if (!step) return;
    event.preventDefault();
    setActive((current) => Math.min(shown.length - 1, Math.max(0, (current ?? shown.length - (step === 1 ? 1 : 0)) + step)));
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <ul className="flex gap-4 text-sm">
          <li className="flex items-center gap-2"><span aria-hidden className="size-2.5 rounded-[3px] bg-in" />Money in</li>
          <li className="flex items-center gap-2"><span aria-hidden className="size-2.5 rounded-[3px] bg-out" />Money out</li>
        </ul>
        <div className="flex w-full items-center justify-end gap-1.5 sm:w-auto">
          {!period && <Segmented label="Period" options={RANGES} value={range} onChange={(next) => { setRange(next); setActive(null); }} className="flex-1 sm:flex-none" />}
          <IconButton name={table ? "chart" : "table"} label={table ? "Show as a chart" : "Show as a table"} onClick={() => setTable(!table)} />
        </div>
      </div>

      {table ? (
        <div tabIndex={0} role="region" aria-label="Money in and out by day" className="mt-4 h-64 overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-surface text-muted">
              <tr>
                <th scope="col" className="py-2 text-left font-medium">Day</th>
                <th scope="col" className="py-2 text-right font-medium">Money in</th>
                <th scope="col" className="py-2 text-right font-medium">Money out</th>
              </tr>
            </thead>
            <tbody>
              {shown.filter((item) => item.cashIn.minor || item.cashOut.minor).reverse().map((item) => (
                <tr key={item.date} className="border-t border-line tabular-nums">
                  <th scope="row" className="py-2 text-left font-normal">{dayLabel(item.date, true)}</th>
                  <td className="py-2 text-right">{item.cashIn.display}</td>
                  <td className="py-2 text-right">{item.cashOut.display}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="mt-6 flex">
          <div aria-hidden className="relative mr-2 h-56 w-11 shrink-0 text-right text-xs text-muted tabular-nums">
            {top > 0 && <span className="absolute right-0 -translate-y-1/2" style={{ top: `${zero - height(top)}%` }}>{compactMoney(top, currency)}</span>}
            <span className="absolute right-0 -translate-y-1/2" style={{ top: `${zero}%` }}>0</span>
            {low > 0 && <span className="absolute right-0 -translate-y-1/2" style={{ top: `${zero + height(low)}%` }}>{compactMoney(low, currency)}</span>}
          </div>
          <div className="min-w-0 flex-1">
            <div
              role="img"
              tabIndex={0}
              aria-label={`Money in and out for ${span}. Use the arrow keys to read each day, or show it as a table.`}
              onKeyDown={onKey}
              onBlur={() => setActive(null)}
              onPointerLeave={() => setActive(null)}
              className="relative h-56"
            >
              {[zero - height(top), zero + height(low)].map((at, index) => <span key={index} aria-hidden className="absolute inset-x-0 h-px bg-line" style={{ top: `${at}%` }} />)}
              <div key={range} className="absolute inset-0 flex">
                {shown.map((item, index) => (
                  <div
                    key={item.date}
                    onPointerEnter={() => setActive(index)}
                    onPointerDown={() => setActive(index)}
                    className={`relative flex-1 transition-colors duration-100 ${active === index ? "bg-sunken" : ""}`}
                    style={{ "--d": `${200 + (index / shown.length) * 420}ms` } as CSSProperties}
                  >
                    <span className="absolute left-1/2 w-[min(68%,24px)] origin-bottom -translate-x-1/2 animate-[grow-y_620ms_var(--curve-out)_var(--d)_backwards] rounded-t-[min(4px,20%)] bg-in" style={{ bottom: `calc(${100 - zero}% + 1px)`, height: `${height(item.cashIn.minor)}%` }} />
                    <span className="absolute left-1/2 w-[min(68%,24px)] origin-top -translate-x-1/2 animate-[grow-y_620ms_var(--curve-out)_var(--d)_backwards] rounded-b-[min(4px,20%)] bg-out" style={{ top: `calc(${zero}% + 1px)`, height: `${height(item.cashOut.minor)}%` }} />
                  </div>
                ))}
              </div>
              <span aria-hidden className="absolute inset-x-0 h-px bg-line-strong" style={{ top: `${zero}%` }} />
              {top + low === 0 && <p className="absolute inset-x-0 top-1/2 -translate-y-9 text-center text-muted">No money moved in {span}.</p>}
              {day && (
                <div
                  role="status"
                  className="pointer-events-none absolute -top-3 z-10 w-max rounded-control bg-ink px-3 py-2 text-sm text-page shadow-pop transition-[left] duration-150 ease-out"
                  style={{ left: `${((active! + 0.5) / shown.length) * 100}%`, translate: `${-((active! + 0.5) / shown.length) * 100}% 0` }}
                >
                  <p className="font-semibold">{dayLabel(day.date, true)}</p>
                  <p className="flex items-center gap-2 tabular-nums"><span className="size-2 rounded-[2px] bg-in" />In {day.cashIn.display}</p>
                  <p className="flex items-center gap-2 tabular-nums"><span className="size-2 rounded-[2px] bg-out" />Out {day.cashOut.display}</p>
                </div>
              )}
            </div>
            <div aria-hidden className="relative mt-2 h-5 text-xs text-muted">
              {shown.map((item, index) =>
                (shown.length - 1 - index) % every === 0 ? (
                  <span key={item.date} className="absolute whitespace-nowrap" style={{ left: `${((index + 0.5) / shown.length) * 100}%`, translate: `${-((index + 0.5) / shown.length) * 100}% 0` }}>{dayLabel(item.date)}</span>
                ) : null,
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
