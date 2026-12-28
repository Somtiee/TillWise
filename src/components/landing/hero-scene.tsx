"use client";

import type { CSSProperties, ReactNode } from "react";
import { Icon } from "@/components/icons";
import { IconButton } from "@/components/ui/button";
import { Figure } from "@/components/ui/figure";
import { SampleFrame } from "@/components/ui/states";
import type { SampleDay } from "@/sample/landing";
import { useScene } from "./use-scene";

interface StockRow { name: string; unit: string; left: number; reorder: number; full: number }

/** One morning at the till, in five beats. Each change on screen is caused by the slip that arrives beside it. */
export function HeroScene({ day, stock }: { day: SampleDay; stock: StockRow[] }) {
  // The first beat waits for the sheet to finish printing.
  const { ref, beat, paused, toggle, still, go } = useScene(day.beats.length, (at) => (at === 0 ? 3400 : 3600));
  const { at, caption } = day.beats[beat]!;
  const low = at.rice < 10;
  return (
    <div ref={ref} className="relative">
      <SampleFrame module="overview, showing how one sale moves through the business" showcase className="text-center text-muted">
        <div aria-hidden className="relative mx-auto max-w-[60rem] text-left text-ink">
          <div className="feed-window">
            <div className="feed-sheet rounded-b-card border-x border-b border-line bg-surface shadow-pop">
              <div className="flex items-center justify-between gap-3 px-5 pt-7 pb-3 sm:px-7 min-[87.5rem]:px-12">
                <p className="display text-lg sm:text-xl">{day.shop}</p>
                <p className="text-sm text-muted">Today so far</p>
              </div>
              <div className="grid gap-x-8 gap-y-6 px-5 pb-6 sm:px-7 min-[87.5rem]:px-12 md:grid-cols-[1.1fr_1fr] lg:grid-cols-[1.05fr_1.15fr_0.95fr]">
                <dl className="space-y-2.5">
                  <Line label="Sales" value={at.sales} />
                  <Line label="Cost of goods" value={at.cost} less />
                  <Line label="Gross profit" value={at.gross} strong />
                  <Line label="Expenses" value={at.expenses} less />
                  <div className="@container border-t-[3px] border-double border-line-strong/60 pt-3">
                    <dt className="font-semibold">Net profit</dt>
                    <dd><Figure value={at.net} fit={2.75} className="leading-tight" /></dd>
                  </div>
                </dl>

                <div className="hidden min-w-0 flex-col md:flex">
                  <div className="grid grid-cols-2 gap-5">
                    <Tile label="Money in" value={at.moneyIn} />
                    <Tile label="Customers owe" value={at.owed} />
                  </div>
                  <div className="mt-auto flex h-36 items-end gap-2 border-b border-line-strong pt-6">
                    {[...day.week, at.todayBar].map((height, index) => (
                      <span key={index} className="grow-y relative h-full flex-1 origin-bottom animate-[grow-y_900ms_var(--curve-out)_var(--d)_backwards]" style={{ "--d": `${1100 + index * 70}ms` } as CSSProperties}>
                        <span className={`bar absolute inset-0 rounded-t-[4px] ${index === 6 ? "bg-in" : "bg-in/25"}`} style={{ transform: `scaleY(${height / 100})` }} />
                      </span>
                    ))}
                  </div>
                  <p className="mt-1.5 flex justify-between text-xs text-muted"><span>Last seven days</span><span className="font-semibold text-ink">Today</span></p>
                </div>

                <div className="hidden lg:block">
                  <p className="text-sm text-muted">On the shelves</p>
                  <ul className="mt-2 space-y-3.5">
                    {stock.map((item, index) => {
                      const left = index === 0 ? at.rice : item.left;
                      const warn = left <= item.reorder;
                      return (
                        <li key={item.name}>
                          <p className="flex justify-between gap-3"><span className="truncate font-medium">{item.name}</span><span className={`tabular-nums ${warn ? "font-semibold text-warn" : "text-muted"}`}>{left} {item.unit}</span></p>
                          <span className="mt-1.5 block h-1.5 bg-sunken"><span className={`meter block h-full ${warn ? "bg-warn" : "bg-in"}`} style={{ transform: `scaleX(${left / item.full})` }} /></span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </div>
            </div>
          </div>

          {/* The slips. On phones they share one place under the sheet; on wide screens each has its own corner. */}
          <div className="relative -mt-5 h-40 min-[87.5rem]:static min-[87.5rem]:mt-0 min-[87.5rem]:h-0">
            <Slip on={beat === 1} wide={beat >= 1} className="min-[87.5rem]:top-[30%] min-[87.5rem]:-left-[12.5rem]" drift="-70px" from={{ "--from-x": "-60px", "--from-y": "0px" }}>
              <p className="flex items-center gap-2 text-sm text-muted"><Icon name="in" className="size-4 text-in" />{day.sale.number}, {day.sale.customer}</p>
              <p className="mt-1 font-semibold">{day.sale.item}</p>
              <p className="figures mt-1 text-xl">{day.sale.total}</p>
              <p className="mt-1 text-sm text-muted">{day.sale.paid} paid, the rest on credit</p>
            </Slip>
            <Slip on={beat === 2} wide={beat >= 2 && low} className="min-[87.5rem]:top-[6%] min-[87.5rem]:-right-[12.5rem] min-[87.5rem]:left-auto" drift="-130px" from={{ "--from-x": "60px", "--from-y": "0px" }}>
              <p className="flex items-center gap-2 font-semibold"><span className="flex size-8 items-center justify-center rounded-lg bg-warn-soft text-warn"><Icon name="bell" className="size-[1.1rem]" /></span>Rice 50kg is running low</p>
              <p className="mt-1.5 text-sm text-muted">9 bags left, reorder at 10</p>
            </Slip>
            <Slip on={beat === 3 ? true : beat === 4 ? "torn" : false} wide={beat === 3 ? true : beat === 4 ? "torn" : false} pink className="min-[87.5rem]:top-[50%] min-[87.5rem]:-right-[12.5rem] min-[87.5rem]:left-auto" drift="-40px" from={{ "--from-y": "-24px" }}>
              <p className="font-semibold">Record {day.fuel} for generator fuel</p>
              <p className="mt-0.5 text-sm text-muted">Proposed by the copilot</p>
              <p className="mt-3 flex gap-2 text-sm font-semibold"><span className="flex items-center gap-1.5 rounded-control bg-brand px-3 py-1.5 text-on-brand"><Icon name="check" className="size-4" />Approve</span><span className="rounded-control border border-line bg-raised px-3 py-1.5">Reject</span></p>
            </Slip>
          </div>
        </div>

        <div className="mx-auto mt-2 flex max-w-xl items-center gap-3 text-left text-ink lg:mt-6 lg:justify-center">
          {!still && <IconButton name={paused ? "play" : "pause"} label={paused ? "Play the scene" : "Pause the scene"} onClick={toggle} className="border border-line bg-surface" />}
          <p key={beat} className="say min-h-12 flex-1 content-center font-medium lg:min-h-0 lg:flex-none">{caption}</p>
          <span className="flex">
            {day.beats.map((item, index) => (
              <button key={item.caption} type="button" aria-label={`Show moment ${index + 1} of ${day.beats.length}`} aria-current={index === beat || undefined} onClick={() => go(index)} className="flex h-11 w-6 items-center justify-center">
                <span className={`h-2 w-2 transition-[background-color,transform] duration-300 ${index === beat ? "scale-125 bg-brand" : "bg-line-strong/50"}`} />
              </button>
            ))}
          </span>
        </div>
      </SampleFrame>
    </div>
  );
}

function Line({ label, value, less = false, strong = false }: { label: string; value: string; less?: boolean; strong?: boolean }) {
  return (
    <div className={`flex items-baseline ${strong ? "border-t border-line pt-2.5 font-semibold" : ""}`}>
      <dt>{less && <span className="text-muted">less </span>}{less ? label.toLowerCase() : label}</dt>
      <span className="leader border-line-strong/50!" />
      <dd key={value} className="flash rounded-sm px-0.5 whitespace-nowrap tabular-nums">{value}</dd>
    </div>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="@container min-w-0">
      <p className="text-sm text-muted">{label}</p>
      <Figure value={value} fit={1.375} />
    </div>
  );
}

type Shown = boolean | "torn";

function Slip({ on, wide, className, pink = false, drift, from, children }: { on: Shown; wide: Shown; className: string; pink?: boolean; drift: string; from: Record<string, string>; children: ReactNode }) {
  const look = pink ? "torn border-t-[3px] border-dashed border-slip-line bg-slip pb-6" : "rounded-card border border-line bg-raised pb-4 shadow-pop";
  const place = "absolute inset-x-3 top-0 sm:inset-x-auto sm:left-1/2 sm:w-80 sm:-ml-40 min-[87.5rem]:ml-0 min-[87.5rem]:w-60";
  return (
    <>
      <div className={`${place} min-[87.5rem]:hidden`}><div data-on={on} className={`slip px-4 pt-3.5 ${look}`} style={from as CSSProperties}>{children}</div></div>
      <div className={`drift-up hidden min-[87.5rem]:block ${place} ${className}`} style={{ "--drift": drift } as CSSProperties}><div data-on={wide} className={`slip px-4 pt-3.5 ${look}`} style={from as CSSProperties}>{children}</div></div>
    </>
  );
}

