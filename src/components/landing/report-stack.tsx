"use client";

import { motion } from "motion/react";
import { useState } from "react";
import { Icon } from "@/components/icons";
import { SampleFrame } from "@/components/ui/states";
import type { SampleReport } from "@/sample/landing";

/** Three reports in a pile. Choose one by name, or on a phone swipe the top sheet away. */
export function ReportStack({ reports }: { reports: SampleReport[] }) {
  const [front, setFront] = useState(0);
  const next = () => setFront((front + 1) % reports.length);
  return (
    <SampleFrame module="reports" showcase className="text-muted">
      <div className="grid gap-12 text-ink lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-center lg:gap-20">
        <div className="mx-auto grid w-full max-w-md pt-8">
          {reports.map((report, index) => {
            const depth = (index - front + reports.length) % reports.length;
            return (
              <div key={report.name} data-depth={depth} inert={depth > 0} className="report col-start-1 row-start-1" style={{ zIndex: reports.length - depth }}>
                <motion.article
                  drag={depth === 0 ? "x" : false}
                  dragSnapToOrigin
                  dragElastic={0.5}
                  dragConstraints={{ left: 0, right: 0 }}
                  onDragEnd={(_, info) => Math.abs(info.offset.x) > 70 && next()}
                  className="flex h-full touch-pan-y flex-col border border-(--paper-line) bg-paper p-6 text-paper-ink shadow-pop sm:p-8"
                >
                  <h3 className="display text-xl">{report.name}</h3>
                  <p className="text-sm text-paper-muted">{report.covers}</p>
                  <div aria-hidden className="mt-5 flex h-20 items-end gap-1.5 border-b border-(--paper-line)">
                    {report.bars.map((height, bar) => <span key={bar} className={`flex-1 ${bar === report.bars.length - 1 ? "bg-till" : "bg-till/25"}`} style={{ height: `${height}%` }} />)}
                  </div>
                  <dl className="mt-5 flex-1 space-y-1.5">
                    {report.lines.map((line) => (
                      <div key={line.label} className={`flex items-baseline ${line.strong ? "font-semibold" : ""}`}><dt>{line.label}{line.note && <span className="ml-1.5 text-sm text-paper-muted">{line.note}</span>}</dt><span aria-hidden className="leader" /><dd className="whitespace-nowrap tabular-nums">{line.value}</dd></div>
                    ))}
                  </dl>
                  <p className="mt-4 flex items-baseline justify-between gap-3 border-t-[3px] border-double border-(--paper-line) pt-3"><span className="font-semibold">{report.total.label}</span><span className="figures text-xl">{report.total.value}</span></p>
                </motion.article>
              </div>
            );
          })}
        </div>
        <ul className="divide-y divide-line border-y border-line">
          {reports.map((report, index) => (
            <li key={report.name}>
              <button type="button" aria-pressed={index === front} onClick={() => setFront(index)} className="group flex w-full items-center gap-4 py-5 text-left">
                <span className="flex-1">
                  <span className={`display block text-xl transition-colors ${index === front ? "text-brand" : "group-hover:text-brand"}`}>{report.name}</span>
                  <span className="mt-0.5 block text-muted">{report.why}</span>
                </span>
                <Icon name="right" className={`size-5 transition-[transform,color] duration-300 ${index === front ? "-translate-x-1 rotate-180 text-brand" : "text-muted group-hover:translate-x-1"}`} />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </SampleFrame>
  );
}
