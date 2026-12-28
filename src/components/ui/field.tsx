"use client";

import { type ComponentProps, type ReactNode, useId } from "react";
import { Icon } from "@/components/icons";

export const CONTROL =
  "h-11 w-full min-w-0 rounded-control border border-line-strong/60 bg-surface px-3 transition-[border-color,box-shadow] duration-150 placeholder:text-muted hover:border-line-strong focus:border-brand focus:shadow-[0_0_0_3px_var(--brand-soft)] focus:outline-none user-invalid:border-danger user-invalid:shadow-[0_0_0_3px_var(--danger-soft)]";

function Labelled({ label, hint, id, children, className = "" }: { label: string; hint?: ReactNode; id: string; children: ReactNode; className?: string }) {
  return (
    <div className={`min-w-0 ${className}`}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold">{label}</label>
      {children}
      {hint && <p id={`${id}-hint`} className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

interface Shared {
  label: string;
  hint?: ReactNode;
  wrap?: string;
}

export function TextField({ label, hint, wrap, className = "", ...rest }: ComponentProps<"input"> & Shared) {
  const id = useId();
  return (
    <Labelled label={label} hint={hint} id={id} className={wrap}>
      <input id={id} aria-describedby={hint ? `${id}-hint` : undefined} className={`${CONTROL} ${className}`} {...rest} />
    </Labelled>
  );
}

/** Amounts and quantities stay strings from the keyboard to the server, which does the parsing. */
export function AmountField({ value, onValue, ...rest }: Omit<ComponentProps<typeof TextField>, "value" | "onChange"> & { value: string; onValue: (value: string) => void }) {
  return (
    <TextField
      inputMode="decimal"
      autoComplete="off"
      className="tabular-nums"
      value={value}
      onChange={(event) => onValue(event.target.value.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1"))}
      {...rest}
    />
  );
}

export function SelectField({ label, hint, wrap, children, ...rest }: ComponentProps<"select"> & Shared) {
  const id = useId();
  return (
    <Labelled label={label} hint={hint} id={id} className={wrap}>
      <span className="relative block">
        <select id={id} aria-describedby={hint ? `${id}-hint` : undefined} className={`${CONTROL} appearance-none truncate pr-9`} {...rest}>{children}</select>
        <Icon name="down" className="pointer-events-none absolute top-3.5 right-3 size-4 text-muted" />
      </span>
    </Labelled>
  );
}
