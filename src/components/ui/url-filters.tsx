"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState, useTransition } from "react";
import { Mark } from "@/components/brand";
import { Icon } from "@/components/icons";
import { Button } from "./button";
import { CONTROL } from "./field";

interface UrlState {
  params: URLSearchParams;
  /** Changes the address. Null or an empty text removes a filter, and any change goes back to the first page. */
  set: (changes: Record<string, string | null>) => void;
  pending: boolean;
}
const Url = createContext<UrlState | null>(null);
const useUrl = () => useContext(Url)!;

/**
 * Filters kept in the address, so a filtered list can be shared, exported and gone back to. On phones they fold behind
 * one button, unless they are the only control on the page.
 */
export function UrlFilters({ search, count, always, children }: { search?: string; count: number; always?: boolean; children: ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const set: UrlState["set"] = (changes) => {
    const next = new URLSearchParams(params);
    next.delete("page");
    for (const [name, value] of Object.entries(changes)) {
      if (value) next.set(name, value);
      else next.delete(name);
    }
    start(() => router.replace(`${path}?${next}`, { scroll: false }));
  };
  return (
    <Url value={{ params, set, pending }}>
      <div className="mb-4 print:hidden" aria-busy={pending}>
        {!always && <div className="flex gap-2">
          {search && <UrlSearch label={search} />}
          <Button aria-expanded={open} onClick={() => setOpen(!open)} className="@2xl:hidden" icon="settings">Filter{count > 0 && ` (${count})`}</Button>
        </div>}
        <div className={`${always || open ? "grid" : "hidden"} ${always ? "" : "mt-3"} grid-cols-2 items-end gap-2 @2xl:flex @2xl:flex-wrap`}>
          {children}
          {count > 0 && <Link href={path} scroll={false} className="press flex h-11 items-center px-2 font-semibold text-brand hover:underline">Clear</Link>}
        </div>
      </div>
    </Url>
  );
}

function UrlSearch({ label }: { label: string }) {
  const { params, set, pending } = useUrl();
  const current = params.get("q") ?? "";
  const [text, setText] = useState(current);
  const sent = useRef(current);
  useEffect(() => {
    if (text.trim() === sent.current) return;
    const timer = setTimeout(() => {
      sent.current = text.trim();
      set({ q: sent.current });
    }, 250);
    return () => clearTimeout(timer);
  });
  // Clear, and the browser's back button, change the address without this box.
  useEffect(() => {
    if (current === sent.current) return;
    sent.current = current;
    setText(current);
  }, [current]);
  return (
    <label className="relative min-w-0 flex-1 @2xl:max-w-md">
      <span className="sr-only">{label}</span>
      {pending ? <Mark busy className="absolute top-3 left-3 size-5 text-brand" /> : <Icon name="search" className="pointer-events-none absolute top-3 left-3 size-5 text-muted" />}
      <input type="search" value={text} onChange={(event) => setText(event.target.value)} placeholder={label} className={`${CONTROL} pl-10!`} />
    </label>
  );
}

export function UrlSelect({ name, label, options, fallback = "" }: { name: string; label: string; options: readonly { value: string; label: string }[]; fallback?: string }) {
  const { params, set } = useUrl();
  return (
    <label className="relative block min-w-0">
      <span className="mb-1 block text-xs font-medium text-muted">{label}</span>
      <select value={params.get(name) ?? fallback} onChange={(event) => set({ [name]: event.target.value === fallback ? null : event.target.value })} className={`${CONTROL} appearance-none truncate pr-9 @2xl:w-auto`}>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      <Icon name="down" className="pointer-events-none absolute right-3 bottom-3.5 size-4 text-muted" />
    </label>
  );
}

/** Preset periods, or two dates. The dates are sent together, once both are there and in order. */
export function UrlPeriod({ options, fallback, today, from, to }: { options: readonly { value: string; label: string }[]; fallback: string; today: string; from?: string; to?: string }) {
  const { params, set } = useUrl();
  const chosen = params.get("period") ?? fallback;
  const [dates, setDates] = useState({ from: params.get("from") ?? from ?? today, to: params.get("to") ?? to ?? today });
  function change(next: typeof dates) {
    setDates(next);
    if (next.from && next.to && next.from <= next.to) set({ period: "custom", ...next });
  }
  return (
    <>
      <label className="relative block min-w-0">
        <span className="mb-1 block text-xs font-medium text-muted">Period</span>
        <select
          value={chosen}
          onChange={({ target: { value } }) => (value === "custom" ? set({ period: value, ...dates }) : set({ period: value === fallback ? null : value, from: null, to: null }))}
          className={`${CONTROL} appearance-none truncate pr-9 @2xl:w-auto`}
        >
          {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
        <Icon name="down" className="pointer-events-none absolute right-3 bottom-3.5 size-4 text-muted" />
      </label>
      {chosen === "custom" &&
        (["from", "to"] as const).map((name) => (
          <label key={name} className="block min-w-0">
            <span className="mb-1 block text-xs font-medium text-muted capitalize">{name}</span>
            <input type="date" value={dates[name]} min={name === "to" ? dates.from : undefined} max={name === "from" ? dates.to : today} onChange={(event) => change({ ...dates, [name]: event.target.value })} className={`${CONTROL} @2xl:w-auto`} />
          </label>
        ))}
    </>
  );
}

export function Pager({ total, page, pageSize }: { total: number; page: number; pageSize: number }) {
  const path = usePathname();
  const params = useSearchParams();
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages < 2 && page < 2) return null;
  const href = (to: number) => {
    const next = new URLSearchParams(params);
    if (to > 1) next.set("page", String(to));
    else next.delete("page");
    return `${path}?${next}`;
  };
  const look = "press flex size-11 items-center justify-center rounded-control text-muted";
  const step = (to: number, label: string, flip: boolean) =>
    to < 1 || to > pages ? (
      <span aria-hidden className={`${look} opacity-40`}><Icon name="right" className={`size-5 ${flip ? "rotate-180" : ""}`} /></span>
    ) : (
      <Link href={href(to)} aria-label={label} className={`${look} hover:bg-sunken hover:text-ink`}><Icon name="right" className={`size-5 ${flip ? "rotate-180" : ""}`} /></Link>
    );
  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-3 border-t border-line py-1.5 pr-2 pl-4 text-sm text-muted sm:pl-5 print:hidden">
      <span className="tabular-nums">{total ? `${(page - 1) * pageSize + 1} to ${Math.min(page * pageSize, total)} of ${total}` : "Nothing here"}</span>
      <span className="flex items-center">{step(page - 1, "Previous page", true)}{step(page + 1, "Next page", false)}</span>
    </nav>
  );
}

/** Downloads the list as it is filtered now. */
export function ExportLink({ name }: { name: string }) {
  const params = useSearchParams();
  return (
    <a href={`/api/export/${name}?${params}`} download className="press inline-flex h-11 items-center gap-2 rounded-control border border-line bg-raised px-4 font-semibold hover:border-line-strong">
      <Icon name="upload" className="size-[1.15em] rotate-180" />
      Export
    </a>
  );
}
