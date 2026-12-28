"use client";

import { AnimatePresence, motion } from "motion/react";
import { type CSSProperties, useState } from "react";
import { Mark } from "@/components/brand";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { SampleFrame } from "@/components/ui/states";
import type { SampleDay } from "@/sample/landing";
import { useSeen } from "./use-scene";

const wait = (ms: number) => ({ "--wait": `${ms}ms` }) as CSSProperties;

/** A sample conversation. The questions are the visitor's to press; the slip can be approved or turned down. */
export function CopilotDemo({ day, owing }: { day: SampleDay; owing: { name: string; owes: string; since: string }[] }) {
  const [ref, seen] = useSeen<HTMLDivElement>();
  const [at, setAt] = useState(0);
  const [decision, setDecision] = useState<"approve" | "reject" | null>(null);
  const { closing } = day;
  const talks = [
    { ask: "How is today going?", step: "Totalled the day", answer: <>Sales are <strong>{closing.sales}</strong>, and <strong>{closing.net}</strong> of that is profit after costs.</>, proof: [["Gross profit", closing.gross], ["Expenses", closing.expenses], ["Net profit", closing.net]] },
    { ask: "Who owes us money?", step: "Checked the customers", answer: <>{owing.length} customers owe <strong>{closing.owed}</strong> between them. {owing[0]!.name} owes the most.</>, proof: owing.map((debt) => [debt.name, debt.owes]) },
    { ask: `Record ${day.fuel} for generator fuel`, step: "Prepared an expense", answer: <>Ready to record. It changes your money, so it needs your approval first.</>, proof: null },
  ];
  const talk = talks[at]!;
  function choose(index: number) {
    setAt(index);
    setDecision(null);
  }
  return (
    <SampleFrame module="conversation with the copilot" showcase className="text-white/85">
      <div ref={ref} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] lg:gap-14">
        <ul className="flex flex-col gap-2 lg:justify-center">
          {talks.map((item, index) => (
            <li key={item.ask}>
              <button type="button" aria-pressed={index === at} onClick={() => choose(index)} className={`press flex min-h-12 w-full items-center justify-between gap-3 rounded-control border px-4 py-2.5 text-left font-semibold text-on-till focus-visible:outline-white ${index === at ? "border-white bg-white/12" : "border-white/25 hover:border-white/60"}`}>
                {item.ask}
                <Icon name="right" className={`size-4 transition-transform duration-300 ${index === at ? "translate-x-0.5" : "opacity-50"}`} />
              </button>
            </li>
          ))}
        </ul>
        <div aria-live="polite" className="min-h-[23rem] rounded-card bg-page p-5 text-ink sm:min-h-[21rem] sm:p-7">
          {seen && (
            <div key={at} className="space-y-5">
              <p className="say ml-auto w-fit max-w-[85%] rounded-card rounded-br-sm bg-brand px-3.5 py-2 text-on-brand">{talk.ask}</p>
              <div className="flex gap-3">
                <Mark className="say mt-0.5 size-6 shrink-0 text-brand" />
                <div className="min-w-0 flex-1">
                  <p className="say flex w-fit items-center gap-1 rounded-md bg-sunken px-2 py-0.5 text-xs font-medium text-muted" style={wait(380)}><Icon name="check" className="size-3.5" />{talk.step}</p>
                  <p className="say mt-3 text-base" style={wait(700)}>{talk.answer}</p>
                  {talk.proof && (
                    <dl className="say mt-4 max-w-md space-y-1.5 border-t border-line pt-4" style={wait(980)}>
                      {talk.proof.map(([label, value]) => <div key={label} className="flex items-baseline"><dt>{label}</dt><span aria-hidden className="leader border-line-strong/50!" /><dd className="font-semibold tabular-nums">{value}</dd></div>)}
                    </dl>
                  )}
                  {!talk.proof && (
                    <div className="say mt-4 max-w-md" style={wait(980)}>
                      <AnimatePresence mode="wait" initial={false}>
                        {decision ? (
                          <motion.p key="done" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="flex gap-2">
                            <Icon name={decision === "approve" ? "check" : "close"} className="mt-0.5 size-4" />
                            <span><strong>{decision === "approve" ? "Approved." : "Rejected."}</strong> {decision === "approve" ? `Net profit is now ${closing.net}.` : "Nothing was recorded."}</span>
                          </motion.p>
                        ) : (
                          <motion.div key="slip" exit={{ opacity: 0, rotate: 5, y: 46, x: 10, transition: { duration: 0.34, ease: [0.55, 0, 0.8, 0.4] } }} style={{ transformOrigin: "0% 0%" }}>
                            <div className="torn border-t-[3px] border-dashed border-slip-line bg-slip px-4 pt-3.5 pb-6">
                              <p className="font-medium">Record {day.fuel} for generator fuel, paid in cash</p>
                              <div className="mt-3 flex gap-2">
                                <Button variant="primary" size="sm" icon="check" onClick={() => setDecision("approve")}>Approve</Button>
                                <Button size="sm" onClick={() => setDecision("reject")}>Reject</Button>
                              </div>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </SampleFrame>
  );
}
