"use client";

import { AnimatePresence, motion } from "motion/react";
import { type CSSProperties, type KeyboardEvent, useRef, useState } from "react";
import { CashFlow, type Day } from "@/components/charts/cash-flow";
import { Chip, SampleFrame } from "@/components/ui/states";

interface Debt { name: string; since: string; owes: string; share: number }
interface StockRow { name: string; unit: string; left: number; reorder: number; full: number }

const QUESTIONS = [
  { id: "cash", ask: "How is the money moving?", note: "Money in rises above the line, money out hangs below it." },
  { id: "owed", ask: "Who owes us?", note: "Every balance, worked out from sales and payments." },
  { id: "stock", ask: "What is running out?", note: "Each shelf against the level where you like to reorder." },
] as const;

/** Three questions an owner asks every morning. The first uses the same chart component as the signed-in overview. */
export function CommandCentre({ days, owing, stock }: { days: Day[]; owing: Debt[]; stock: StockRow[] }) {
  const [at, setAt] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  function onKey(event: KeyboardEvent) {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = (at + step + QUESTIONS.length) % QUESTIONS.length;
    setAt(next);
    list.current?.querySelectorAll<HTMLElement>("[role=tab]")[next]?.focus();
  }
  const current = QUESTIONS[at]!;
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.55fr)] lg:gap-14">
      <div ref={list} role="tablist" aria-label="Questions the overview answers" aria-orientation="vertical" onKeyDown={onKey} className="divide-y divide-line border-y border-line lg:self-start">
        {QUESTIONS.map((question, index) => (
          <button key={question.id} type="button" role="tab" id={`tab-${question.id}`} aria-selected={index === at} aria-controls="centre-panel" tabIndex={index === at ? 0 : -1} onClick={() => setAt(index)} className="question display relative block w-full py-4 text-left text-[clamp(1.25rem,2.2vw,1.75rem)] leading-tight text-muted hover:text-ink lg:py-5">
            {question.ask}
          </button>
        ))}
      </div>
      <SampleFrame module="overview panel" showcase className="text-muted">
        <div id="centre-panel" role="tabpanel" aria-labelledby={`tab-${current.id}`} className="min-h-[29rem] rounded-card border border-line bg-surface p-5 text-ink shadow-card sm:p-7">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={current.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8, transition: { duration: 0.12 } }} transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}>
              <p className="mb-6 text-muted">{current.note}</p>
              {current.id === "cash" && <CashFlow days={days} currency="NGN" />}
              {current.id === "owed" && (
                <ul className="space-y-7">
                  {owing.map((debt, index) => (
                    <li key={debt.name}>
                      <p className="flex items-baseline justify-between gap-4"><span className="text-lg font-semibold">{debt.name}</span><span className="figures text-xl whitespace-nowrap">{debt.owes}</span></p>
                      <span className="mt-2 block h-3 bg-sunken"><span className="grow-x block h-full bg-in" style={{ width: `${debt.share * 100}%`, "--i": index * 2 } as CSSProperties} /></span>
                      <p className="mt-1.5 text-sm text-muted">{debt.since === "today" ? "Since today" : `Waiting ${debt.since}`}</p>
                    </li>
                  ))}
                </ul>
              )}
              {current.id === "stock" && (
                <ul className="space-y-6">
                  {stock.map((item, index) => {
                    const low = item.left <= item.reorder;
                    return (
                      <li key={item.name}>
                        <p className="flex flex-wrap items-center justify-between gap-x-4"><span className="font-semibold">{item.name}</span><span className="tabular-nums">{item.left} {item.unit}</span></p>
                        <span className="relative mt-2 block h-3 bg-sunken">
                          <span className={`grow-x block h-full ${low ? "bg-warn" : "bg-in"}`} style={{ width: `${(item.left / item.full) * 100}%`, "--i": index * 2 } as CSSProperties} />
                          <span aria-hidden className="absolute -inset-y-1 w-0.5 bg-ink" style={{ left: `${(item.reorder / item.full) * 100}%` }} />
                        </span>
                        <p className="mt-1.5 text-sm text-muted">{low ? <Chip tone="warn" icon="alert">Reorder now</Chip> : `Reorder at ${item.reorder}`}</p>
                      </li>
                    );
                  })}
                </ul>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </SampleFrame>
    </div>
  );
}
