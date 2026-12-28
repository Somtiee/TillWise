"use client";

import { useState } from "react";
import { isAmount } from "@/components/entry/parts";
import { useSubmit } from "@/components/entry/use-entry";
import { Icon } from "@/components/icons";
import { useUi } from "@/components/shell/ui-state";
import { Button, IconButton } from "@/components/ui/button";
import { AmountField, CONTROL, TextField } from "@/components/ui/field";
import { type ExtractedItem, EXTRACTED_FIELDS, type Extraction, type FieldName, type Source } from "@/documents/extraction";
import { FIELD_LABELS } from "./look";
const DATES: FieldName[] = ["invoiceDate", "dueDate"];
const AMOUNTS: FieldName[] = ["subtotal", "tax", "total"];

const Read = ({ source, changed }: { source: Source | null | undefined; changed: boolean }) =>
  source && !changed ? <>Read from {source.page && `page ${source.page}: `}<q className="italic">{source.quote.slice(0, 90)}</q></> : null;

/** What was read, beside the paper it was read from. Nothing is used until a person has been through it. */
export function ReviewForm({ documentId, found, checked, supplierSide }: { documentId: string; found: Extraction | null; checked: boolean; supplierSide: boolean }) {
  const { session } = useUi();
  const { submit, busy, error } = useSubmit("review_document", () => undefined);
  const [values, setValues] = useState(() => Object.fromEntries(EXTRACTED_FIELDS.map((name) => [name, found?.[name]?.value ?? ""])) as Record<FieldName, string>);
  const [items, setItems] = useState<ExtractedItem[]>(found?.items ?? []);
  const set = (name: FieldName, value: string) => setValues((current) => ({ ...current, [name]: value }));
  const setItem = (index: number, change: Partial<ExtractedItem>) => setItems((current) => current.map((item, at) => (at === index ? { ...item, ...change } : item)));
  const shown = EXTRACTED_FIELDS.filter((name) => (name === "supplier" ? supplierSide || values.supplier : name === "customer" ? !supplierSide || values.customer : true));
  const amountsFine = AMOUNTS.every((name) => !values[name] || isAmount(values[name]));

  function save() {
    const fields: Record<string, unknown> = {};
    for (const name of EXTRACTED_FIELDS) {
      const value = values[name].trim();
      if (value) fields[name] = { value, source: value === found?.[name]?.value ? (found[name]!.source ?? null) : null };
    }
    void submit({ documentId, fields: { ...fields, items: items.filter((item) => item.description.trim()).map((item) => ({ ...item, description: item.description.trim(), quantity: item.quantity || null, unitCost: item.unitCost || null, total: item.total || null })) } });
  }
  return (
    <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); save(); }}>
      <div className="grid gap-3 @md:grid-cols-2">
        {shown.map((name) => {
          const hint = <Read source={found?.[name]?.source} changed={values[name] !== (found?.[name]?.value ?? "")} />;
          return AMOUNTS.includes(name)
            ? <AmountField key={name} label={`${FIELD_LABELS[name]} (${session.currency})`} value={values[name]} onValue={(value) => set(name, value)} hint={hint} />
            : <TextField key={name} label={FIELD_LABELS[name]} type={DATES.includes(name) ? "date" : "text"} maxLength={200} autoComplete="off" value={values[name]} onChange={(event) => set(name, event.target.value)} hint={hint} />;
        })}
      </div>
      <fieldset>
        <legend className="mb-1.5 text-sm font-semibold">Items</legend>
        {items.length === 0 && <p className="text-sm text-muted">None {found ? "were found" : "yet"}. Add them if you want them on file.</p>}
        <ul className="space-y-2">
          {items.map((item, index) => (
            <li key={index} className="grid grid-cols-[1fr_1fr_1fr_auto] items-center gap-2">
              <input aria-label={`Item ${index + 1}`} placeholder="Item" maxLength={200} value={item.description} onChange={(event) => setItem(index, { description: event.target.value })} className={`${CONTROL} col-span-3`} />
              <IconButton name="close" label={`Remove item ${index + 1}`} onClick={() => setItems(items.filter((_, at) => at !== index))} />
              {(["quantity", "unitCost", "total"] as const).map((name) => (
                <input key={name} aria-label={`${{ quantity: "Quantity", unitCost: "Cost of one", total: "Total" }[name]} of item ${index + 1}`} placeholder={{ quantity: "Quantity", unitCost: "Each", total: "Total" }[name]} inputMode="decimal" value={item[name] ?? ""} onChange={(event) => setItem(index, { [name]: event.target.value.replace(/[^\d.]/g, "") })} className={`${CONTROL} tabular-nums`} />
              ))}
              <span />
            </li>
          ))}
        </ul>
        <Button size="sm" icon="plus" className="mt-2" onClick={() => setItems([...items, { description: "", quantity: null, unitCost: null, total: null, source: null }])}>Add item</Button>
      </fieldset>
      {error && <p role="alert" className="flex gap-2 rounded-control bg-danger-soft px-3 py-2 text-sm text-danger"><Icon name="alert" className="mt-0.5 size-4" />{error}</p>}
      <Button type="submit" variant="primary" size="lg" busy={busy} disabled={!amountsFine} className="w-full">{checked ? "Save these details" : "These details are right"}</Button>
      <p className="text-sm text-muted">This files what the paper says. It records no sale, bill or stock.</p>
    </form>
  );
}
