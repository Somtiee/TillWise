"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { command } from "@/client/api";
import { useSubmit } from "@/components/entry/use-entry";
import { useUi } from "@/components/shell/ui-state";
import { Button, IconButton } from "@/components/ui/button";
import { AmountField, TextField } from "@/components/ui/field";
import { Check } from "@/components/entry/parts";

export interface TaxRow { id: string; name: string; rate: string; byDefault: boolean }
export interface CategoryRow { id: string; name: string; hidden?: boolean }

/** Taxes the owner chose. None are assumed: which ones apply, and at what rate, depends on the country and the business. */
export function TaxList({ taxes }: { taxes: TaxRow[] }) {
  const { session, openEntry } = useUi();
  const router = useRouter();
  const [name, setName] = useState("");
  const [rate, setRate] = useState("");
  const { submit, busy, error } = useSubmit("create_tax_rate", () => {
    setName("");
    setRate("");
  });
  async function setDefault(tax: TaxRow, byDefault: boolean) {
    await command("update_tax_rate", { taxRateId: tax.id, byDefault }, crypto.randomUUID()).then(() => router.refresh(), (failure: Error) => toast.error(failure.message));
  }
  return (
    <div>
      <p className="mb-3 text-muted">Taxes you add to your sales, if any. Ask your tax office or accountant which apply to you.</p>
      {taxes.length > 0 && (
        <ul className="mb-4 divide-y divide-line border-y border-line">
          {taxes.map((tax) => (
            <li key={tax.id} className="flex items-center justify-between gap-3 py-1.5">
              <span className="min-w-0 font-medium">{tax.name} {tax.rate}</span>
              <span className="flex shrink-0 items-center gap-1">
                {session.isOwner ? <Check checked={tax.byDefault} onChange={(on) => setDefault(tax, on)}><span className="text-sm">Every sale</span></Check> : <span className="py-2 text-sm text-muted">{tax.byDefault ? "On every sale" : "When chosen"}</span>}
                {session.isOwner && <IconButton name="close" label={`Remove ${tax.name}`} onClick={() => openEntry({ kind: "confirm", command: "update_tax_rate", input: { taxRateId: tax.id, remove: true }, title: `Stop using ${tax.name}?`, note: "New sales will not offer it. Sales already recorded keep it.", label: "Remove tax", danger: true })} />}
              </span>
            </li>
          ))}
        </ul>
      )}
      {session.isOwner && (
        <form onSubmit={(event) => { event.preventDefault(); submit({ name, rate }); }} className="flex items-end gap-2">
          <TextField wrap="flex-1" label="Tax name" value={name} onChange={(event) => setName(event.target.value)} placeholder="VAT" required maxLength={40} autoComplete="off" />
          <AmountField wrap="w-24" label="Rate %" value={rate} onValue={setRate} placeholder="0" required />
          <Button type="submit" busy={busy}>Add</Button>
        </form>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
    </div>
  );
}

/** A short list of names that can be added to, renamed and, for expenses, hidden. */
export function CategoryList({ rows, kind }: { rows: CategoryRow[]; kind: "expense" | "product" }) {
  const { openEntry } = useUi();
  const [name, setName] = useState("");
  const { submit, busy, error } = useSubmit(kind === "expense" ? "create_expense_category" : "save_product_category", () => setName(""));
  const rename = (row: CategoryRow) =>
    openEntry({ kind: "confirm", command: kind === "expense" ? "update_expense_category" : "save_product_category", input: kind === "expense" ? { category: row.id } : { categoryId: row.id }, title: `Rename ${row.name}`, note: "Everything already in it follows the new name.", label: "Rename", ask: { field: "name", label: "Name", value: row.name } });
  const hide = (row: CategoryRow) =>
    openEntry({ kind: "confirm", command: "update_expense_category", input: { category: row.id, hidden: !row.hidden }, title: row.hidden ? `Use ${row.name} again?` : `Hide ${row.name}?`, note: row.hidden ? "It comes back to the expense form." : "It leaves the expense form. Expenses already recorded keep it.", label: row.hidden ? "Show" : "Hide" });
  return (
    <div>
      {rows.length > 0 && (
        <ul className="mb-4 divide-y divide-line border-y border-line">
          {rows.map((row) => (
            <li key={row.id} className="flex items-center justify-between gap-3">
              <span className={`min-w-0 truncate ${row.hidden ? "text-muted line-through" : "font-medium"}`}>{row.name}</span>
              <span className="flex shrink-0">
                <Button size="sm" variant="ghost" aria-label={`Rename ${row.name}`} onClick={() => rename(row)}>Rename</Button>
                {kind === "expense" && <Button size="sm" variant="ghost" aria-label={`${row.hidden ? "Show" : "Hide"} ${row.name}`} onClick={() => hide(row)}>{row.hidden ? "Show" : "Hide"}</Button>}
              </span>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={(event) => { event.preventDefault(); submit({ name }); }} className="flex items-end gap-2">
        <TextField wrap="flex-1" label="New category" value={name} onChange={(event) => setName(event.target.value)} required minLength={2} maxLength={40} autoComplete="off" />
        <Button type="submit" busy={busy}>Add</Button>
      </form>
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
    </div>
  );
}
