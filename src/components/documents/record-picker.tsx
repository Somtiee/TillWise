"use client";

import { useEffect, useState } from "react";
import { useList, useSubmit } from "@/components/entry/use-entry";
import { Icon } from "@/components/icons";
import { useUi } from "@/components/shell/ui-state";
import { Button, IconButton } from "@/components/ui/button";
import { SelectField, TextField } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { Empty } from "@/components/ui/states";
import type { LinkType } from "@/documents/categories";

const TYPES: Record<LinkType, string> = { sale: "Sale", purchase: "Delivery from a supplier", order: "Purchase order", quotation: "Supplier quotation", expense: "Expense", product: "Product" };
const NAMES: Record<LinkType, string> = { sale: "Sale number, customer or reference", purchase: "Delivery number, supplier or invoice", order: "Order number or supplier", quotation: "Supplier", expense: "What it was for", product: "Name or code" };

/** Attaches a document to the record it belongs to. */
export function AttachRecord({ documentId, supplier, customer, suggested }: { documentId: string; supplier: { id: string; name: string } | null; customer: { id: string; name: string } | null; suggested: LinkType }) {
  const { session } = useUi();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<LinkType>(session.isManager ? suggested : "sale");
  const [text, setText] = useState("");
  const [search, setSearch] = useState("");
  const [everyone, setEveryone] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSearch(text.trim()), 200);
    return () => clearTimeout(timer);
  }, [text]);
  const party = type === "sale" ? customer : type === "product" ? null : supplier;
  const { rows, error: failed } = useList<{ id: string; label: string; detail: string | null; amount: string | null }>(open ? "find_records" : null, { type, search: search || undefined, ...(party && !everyone && (type === "sale" ? { customerId: party.id } : { supplierId: party.id })) });
  const { submit, busy, error } = useSubmit("link_document", () => setOpen(false));
  return (
    <>
      <Button size="sm" icon="plus" onClick={() => setOpen(true)}>Attach</Button>
      <Sheet open={open} onOpenChange={setOpen} title="Attach to a record" description="So the paper can be opened from the record, and the record from the paper.">
        <div className="space-y-3">
          <SelectField label="Kind of record" value={type} onChange={(event) => setType(event.target.value as LinkType)}>
            {(Object.keys(TYPES) as LinkType[]).filter((name) => session.isManager || name === "sale" || name === "product").map((name) => <option key={name} value={name}>{TYPES[name]}</option>)}
          </SelectField>
          <TextField label="Find it" type="search" placeholder={NAMES[type]} value={text} onChange={(event) => setText(event.target.value)} autoComplete="off" />
          {party && (
            <p className="text-sm text-muted">
              {everyone ? "Showing everyone's." : `Showing ${party.name}'s.`} <button type="button" className="font-semibold text-brand underline" onClick={() => setEveryone(!everyone)}>{everyone ? `Only ${party.name}` : "Show everyone's"}</button>
            </p>
          )}
          {(error ?? failed) && <p role="alert" className="rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">{error ?? failed}</p>}
          {rows?.length === 0 && <Empty icon="search" title="Nothing matches" />}
          <ul aria-label="Records" className="divide-y divide-line">
            {rows?.map((row) => (
              <li key={row.id}>
                <button type="button" disabled={busy} onClick={() => submit({ documentId, record: { type, id: row.id } })} className="press flex min-h-14 w-full items-center gap-3 rounded-control px-2 py-2 text-left hover:bg-sunken">
                  <span className="min-w-0 flex-1"><span className="block truncate font-medium">{row.label}</span>{row.detail && <span className="block truncate text-sm text-muted">{row.detail}</span>}</span>
                  {row.amount && <span className="figures shrink-0">{row.amount}</span>}
                  <Icon name="right" className="size-4 text-muted" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      </Sheet>
    </>
  );
}

export function Detach({ linkId, label }: { linkId: string; label: string }) {
  const { submit, busy } = useSubmit("unlink_document", () => undefined);
  return <IconButton name="close" label={`Detach ${label}`} disabled={busy} onClick={() => submit({ linkId })} />;
}
