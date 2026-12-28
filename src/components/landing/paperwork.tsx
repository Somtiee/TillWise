"use client";

import { type CSSProperties, type ReactNode, useState } from "react";
import { SampleFrame } from "@/components/ui/states";
import { useSeen } from "./use-scene";

interface Paper { from: string; number: string; due: string; rows: { item: string; qty: string; total: string }[]; total: string }

/** A supplier's invoice and the facts in it. Pointing at a fact shows where on the paper it was read. */
export function Paperwork({ paper }: { paper: Paper }) {
  const [ref, seen] = useSeen<HTMLDivElement>();
  const [lit, setLit] = useState<string | null>(null);
  const facts = [
    { id: "from", label: "Supplier", value: paper.from },
    { id: "number", label: "Invoice", value: paper.number },
    { id: "due", label: "Pay by", value: paper.due },
    { id: "total", label: "To pay", value: paper.total },
  ];
  const Read = ({ id, children }: { id: string; children: ReactNode }) => <span className="read rounded-[2px]" data-lit={lit === id}>{children}</span>;
  return (
    <SampleFrame module="invoice, and what is read from it" showcase className="text-muted">
      <div ref={ref} data-seen={seen} className="grid items-center gap-10 text-ink md:grid-cols-2 lg:gap-16">
        <div data-paper className="torn relative mx-auto w-full max-w-sm -rotate-2 bg-paper px-6 pt-7 pb-10 text-paper-ink">
          <span aria-hidden className="scan absolute inset-x-0 h-1 bg-[var(--out)]" />
          <p className="display text-xl">{Read({ id: "from", children: paper.from })}</p>
          <p className="mt-1 flex justify-between text-sm text-paper-muted"><span>Invoice {Read({ id: "number", children: paper.number })}</span><span>Due {Read({ id: "due", children: paper.due })}</span></p>
          <ul className="mt-6 space-y-2 border-y border-(--paper-line) py-4">
            {paper.rows.map((row) => <li key={row.item} className="flex items-baseline"><span>{row.qty} × {row.item}</span><span className="leader" /><span className="tabular-nums">{row.total}</span></li>)}
          </ul>
          <p className="mt-4 flex items-baseline justify-between"><span className="font-semibold">Total</span><span className="figures text-2xl">{Read({ id: "total", children: paper.total })}</span></p>
        </div>
        <div>
          <dl className="divide-y divide-slip-line border-y border-slip-line">
            {facts.map((fact, index) => (
              <div key={fact.id} style={{ "--i": index } as CSSProperties} onPointerEnter={() => setLit(fact.id)} onPointerLeave={() => setLit(null)} className="found flex items-baseline justify-between gap-4 py-3.5">
                <dt className="text-muted">{fact.label}</dt>
                <dd className="text-lg font-semibold tabular-nums">{fact.value}</dd>
              </div>
            ))}
          </dl>
          <div className="found mt-6" style={{ "--i": 5 } as CSSProperties}>
            <p className="font-semibold">&ldquo;When do we pay {paper.from}?&rdquo;</p>
            <p className="mt-1 text-muted">{paper.total}, by {paper.due}. From invoice {paper.number}.</p>
          </div>
        </div>
      </div>
    </SampleFrame>
  );
}
