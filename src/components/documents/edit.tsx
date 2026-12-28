"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { post } from "@/client/api";
import { EntrySheet } from "@/components/entry/parts";
import { useList, useQuery, useSubmit } from "@/components/entry/use-entry";
import { useUi } from "@/components/shell/ui-state";
import { Button } from "@/components/ui/button";
import { CONTROL, SelectField, TextField } from "@/components/ui/field";
import { CategorySelect } from "./parts";

export interface EditableDocument {
  id: string;
  title: string;
  category: string;
  documentDate: string | null;
  reference: string | null;
  notes: string | null;
  customer: { id: string; name: string } | null;
  supplier: { id: string; name: string } | null;
}

export function EditDocument({ document }: { document: EditableDocument }) {
  const [open, setOpen] = useState(false);
  const [round, setRound] = useState(0);
  return (
    <>
      <Button size="sm" onClick={() => { setRound(round + 1); setOpen(true); }}>Edit</Button>
      {round > 0 && <Form key={round} document={document} open={open} close={() => setOpen(false)} />}
    </>
  );
}

function Form({ document, open, close }: { document: EditableDocument; open: boolean; close: () => void }) {
  const { session } = useUi();
  const { submit, busy, error } = useSubmit("update_document", close);
  const { data: overview } = useQuery<{ custom: { id: string; name: string }[] }>("document_overview");
  const { rows: customers } = useList<{ id: string; name: string }>("list_customers", { limit: 100 });
  const { rows: suppliers } = useList<{ id: string; name: string }>(session.isManager ? "list_suppliers" : null, { limit: 100 });
  const first = { title: document.title, category: document.category, documentDate: document.documentDate ?? "", reference: document.reference ?? "", notes: document.notes ?? "", customerId: document.customer?.id ?? "", supplierId: document.supplier?.id ?? "" };
  const [form, setForm] = useState(first);
  const set = (change: Partial<typeof first>) => setForm({ ...form, ...change });
  const changes = Object.fromEntries(Object.entries(form).filter(([name, value]) => value !== first[name as keyof typeof first]));
  const people = (rows: { id: string; name: string }[] | null, current: { id: string; name: string } | null) => (current && !rows?.some((row) => row.id === current.id) ? [current, ...(rows ?? [])] : rows ?? []);
  return (
    <EntrySheet open={open} close={close} title="Edit details" submitLabel="Save" busy={busy} error={error} disabled={!Object.keys(changes).length} onSubmit={() => submit({ documentId: document.id, ...changes })}>
      <TextField label="Name" value={form.title} maxLength={120} minLength={2} required onChange={(event) => set({ title: event.target.value })} hint="The original file name is kept as well." />
      <CategorySelect value={form.category} onValue={(category) => set({ category })} custom={overview?.custom ?? []} isManager={session.isManager} />
      <div className="grid grid-cols-2 gap-3">
        <TextField label="Date on it" type="date" value={form.documentDate} onChange={(event) => set({ documentDate: event.target.value })} />
        <TextField label="Number on it" value={form.reference} maxLength={60} onChange={(event) => set({ reference: event.target.value })} />
      </div>
      {session.isManager && (
        <SelectField label="Supplier" value={form.supplierId} onChange={(event) => set({ supplierId: event.target.value })}>
          <option value="">None</option>
          {people(suppliers, document.supplier).map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
        </SelectField>
      )}
      <SelectField label="Customer" value={form.customerId} onChange={(event) => set({ customerId: event.target.value })}>
        <option value="">None</option>
        {people(customers, document.customer).map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
      </SelectField>
      <label className="block">
        <span className="mb-1.5 block text-sm font-semibold">Notes</span>
        <textarea rows={3} maxLength={2000} value={form.notes} onChange={(event) => set({ notes: event.target.value })} className={`${CONTROL} h-auto! py-2.5`} />
      </label>
    </EntrySheet>
  );
}

export function ReadAgain({ documentId }: { documentId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="sm"
      busy={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await post(`/api/documents/${documentId}/read`);
          router.refresh();
        } catch (failure) {
          toast.error((failure as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      Read again
    </Button>
  );
}
