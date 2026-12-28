"use client";

import Link from "next/link";
import { type KeyboardEvent, useRef } from "react";

const track = "relative inline-grid auto-cols-fr grid-flow-col rounded-[0.7rem] bg-sunken p-1";
const item = "relative flex h-9 items-center justify-center rounded-lg px-3 text-sm font-semibold whitespace-nowrap transition-colors pointer-coarse:h-10";

/** Slides under the equal-width options. Pure CSS, so it stays put when the sheet around it moves. */
function Thumb({ index, count }: { index: number; count: number }) {
  if (index < 0) return null;
  return (
    <span
      aria-hidden
      className="absolute inset-y-1 left-1 rounded-lg border border-line bg-raised shadow-card transition-transform duration-300 ease-out"
      style={{ width: `calc((100% - 0.5rem) / ${count})`, transform: `translateX(${index * 100}%)` }}
    />
  );
}

/** One choice out of a few, for controls that act on the current view. */
export function Segmented<T extends string>({ label, options, value, onChange, className = "" }: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T, event: React.MouseEvent | KeyboardEvent) => void;
  className?: string;
}) {
  const group = useRef<HTMLDivElement>(null);
  function move(event: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = (options.findIndex((option) => option.value === value) + step + options.length) % options.length;
    group.current?.querySelectorAll<HTMLElement>("[role=radio]")[next]?.focus();
    onChange(options[next]!.value, event);
  }
  return (
    <div ref={group} role="radiogroup" aria-label={label} onKeyDown={move} className={`${track} ${className}`}>
      <Thumb index={options.findIndex((option) => option.value === value)} count={options.length} />
      {options.map((option) => {
        const on = option.value === value;
        return (
          <button key={option.value} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} onClick={(event) => onChange(option.value, event)} className={`${item} ${on ? "text-ink" : "text-muted hover:text-ink"}`}>
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** The same control when each choice is its own address. */
export function SegmentedLinks({ label, options, className = "" }: {
  label: string;
  options: readonly { href: string; label: string; current: boolean }[];
  className?: string;
}) {
  return (
    <nav aria-label={label} className={`${track} ${className}`}>
      <Thumb index={options.findIndex((option) => option.current)} count={options.length} />
      {options.map((option) => (
        <Link key={option.href} href={option.href} scroll={false} aria-current={option.current ? "page" : undefined} className={`${item} ${option.current ? "text-ink" : "text-muted hover:text-ink"}`}>
          {option.label}
        </Link>
      ))}
    </nav>
  );
}
