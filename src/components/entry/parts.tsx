"use client";

import { type ReactNode, useId } from "react";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/field";
import { Segmented } from "@/components/ui/segmented";
import { Sheet } from "@/components/ui/sheet";
import { sentence } from "@/core/text";
import { useList } from "./use-entry";

export interface EntryProps {
  open: boolean;
  close: () => void;
}

export { sentence };
export const BIG = "h-14! text-2xl! font-semibold tabular-nums";

export const isAmount = (value: string) => /^\d{1,12}(\.\d{1,2})?$/.test(value);
export const isQuantity = (value: string) => /^\d{1,9}(\.\d{1,3})?$/.test(value) && Number(value) > 0;

export const METHODS = ["cash", "transfer", "card", "other"].map((value) => ({ value, label: sentence(value) }));

export interface AccountName {
  id: string;
  name: string;
  kind: "cash" | "bank";
}

/** How money moved, and the account only when there is more than one it could be. */
export function MoneyFields({ method, onMethod, accountId, onAccount, label = "Paid by", accountLabel = "Into" }: {
  method: string;
  onMethod: (value: string) => void;
  accountId: string;
  onAccount: (value: string) => void;
  label?: string;
  accountLabel?: string;
}) {
  const { rows } = useList<AccountName>("list_accounts");
  const kind = method === "cash" ? "cash" : "bank";
  const choices = rows?.filter((account) => account.kind === kind) ?? [];
  return (
    <div className="space-y-3">
      <div>
        <p className="mb-1.5 text-sm font-semibold">{label}</p>
        <Segmented
          label={label}
          options={METHODS}
          value={method}
          onChange={(next) => {
            onMethod(next);
            onAccount("");
          }}
          className="w-full"
        />
      </div>
      {choices.length > 1 && (
        <SelectField label={accountLabel} value={accountId || choices[0]!.id} onChange={(event) => onAccount(event.target.value)}>
          {choices.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
        </SelectField>
      )}
    </div>
  );
}

/** Fields most entries can skip, folded away so the short form stays short. */
export function More({ label = "More details", open = false, children }: { label?: string; open?: boolean; children: ReactNode }) {
  return (
    <details open={open} className="group rounded-control border border-line">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-3 font-semibold text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
        {label}
        <Icon name="down" className="size-4 transition-transform duration-200 group-open:rotate-180" />
      </summary>
      <div className="space-y-4 border-t border-line p-3">{children}</div>
    </details>
  );
}

export function Notice({ tone = "warn", children }: { tone?: "warn" | "brand"; children: ReactNode }) {
  return (
    <div className={`flex gap-2.5 rounded-control px-3 py-2.5 text-sm ${tone === "warn" ? "bg-warn-soft text-warn" : "bg-brand-soft text-brand"}`}>
      <Icon name="alert" className="mt-0.5 size-4" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export function Check({ checked, onChange, children }: { checked: boolean; onChange: (checked: boolean) => void; children: ReactNode }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="size-5 shrink-0 accent-(--brand)" />
      <span>{children}</span>
    </label>
  );
}

export function EntrySheet({ open, close, title, description, submitLabel, busy, error, onSubmit, summary, second, danger, disabled, children }: EntryProps & {
  title: string;
  description?: string;
  submitLabel: string;
  busy: boolean;
  error: string | null;
  onSubmit: () => void;
  summary?: ReactNode;
  /** A quieter action beside the main one. */
  second?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && close()}
      title={title}
      description={description}
      footer={
        <>
          {error && (
            <p key={error} role="alert" className="mb-3 flex animate-[rise_300ms_var(--curve-out),nudge_360ms_120ms] gap-2 rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">
              <Icon name="alert" className="mt-0.5 size-4" />
              <span className="whitespace-pre-line">{error}</span>
            </p>
          )}
          {summary}
          <div className="flex gap-2">
            {second}
            <Button type="submit" form={id} variant={danger ? "danger" : "primary"} size="lg" busy={busy} disabled={disabled} className="min-w-0 flex-1">{submitLabel}</Button>
          </div>
        </>
      }
    >
      <form
        id={id}
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        {children}
      </form>
    </Sheet>
  );
}
