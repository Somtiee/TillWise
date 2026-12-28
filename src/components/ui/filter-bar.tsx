"use client";

import { Icon } from "@/components/icons";
import { Segmented } from "./segmented";

/** Search box plus one two-way filter, shared by the list pages. */
export function FilterBar({ label, text, onText, options, value, onValue }: {
  label: string;
  text: string;
  onText: (text: string) => void;
  options: readonly { value: string; label: string }[];
  value: string;
  onValue: (value: string) => void;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <label className="relative w-full sm:w-80">
        <span className="sr-only">{label}</span>
        <Icon name="search" className="pointer-events-none absolute top-3 left-3 size-5 text-muted" />
        <input type="search" value={text} onChange={(event) => onText(event.target.value)} placeholder={label} className="h-11 w-full rounded-control border border-line bg-surface pr-3 pl-10 transition-[border-color,box-shadow] outline-none placeholder:text-muted hover:border-line-strong focus:border-brand focus:shadow-[0_0_0_3px_var(--brand-soft)]" />
      </label>
      <Segmented label="Show" options={options} value={value} onChange={onValue} className="w-full sm:w-auto" />
    </div>
  );
}
