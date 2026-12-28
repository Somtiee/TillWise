"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { post } from "@/client/api";
import { SHEETS, uploadFile } from "@/client/files";
import { fileSize } from "@/components/documents/look";
import { DropZone } from "@/components/documents/upload";
import { Icon, type IconName } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { IMPORTS } from "@/imports/fields";
import { IMPORT_KINDS, type ImportKind } from "@/imports/types";

const ICONS: Record<ImportKind, IconName> = { products: "inventory", opening_stock: "count", customers: "customers", suppliers: "suppliers", sales: "receipt", expenses: "out" };

function Kinds({ value, onValue }: { value: ImportKind | null; onValue: (kind: ImportKind) => void }) {
  return (
    <fieldset>
      <legend className="mb-2 font-semibold">What is in it?</legend>
      <div className="grid gap-2 @lg:grid-cols-2 @4xl:grid-cols-3">
        {IMPORT_KINDS.map((kind) => (
          <label key={kind} className={`press flex cursor-pointer gap-3 rounded-card border p-3.5 transition-colors has-focus-visible:outline-2 ${value === kind ? "border-brand bg-brand-soft" : "border-line bg-surface hover:border-line-strong"}`}>
            <input type="radio" name="kind" value={kind} checked={value === kind} onChange={() => onValue(kind)} className="sr-only" />
            <Icon name={ICONS[kind]} className={`mt-0.5 size-5 ${value === kind ? "text-brand" : "text-muted"}`} />
            <span><span className="block font-semibold">{IMPORTS[kind].title}</span><span className="block text-sm text-pretty text-muted">{IMPORTS[kind].about}</span></span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const begin = (documentId: string, kind: ImportKind) => post<{ importId: string }>("/api/imports", { documentId, kind });

/** The first step: what the spreadsheet holds, then the file itself. */
export function NewImport() {
  const router = useRouter();
  const [kind, setKind] = useState<ImportKind | null>(null);
  const [part, setPart] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function open(file: File) {
    if (!kind) return;
    setError(null);
    setPart(0);
    try {
      // A spreadsheet that is already in the vault is opened again, not stored twice. Its rows are checked against earlier imports.
      const stored = await uploadFile(file, { category: kind === "expenses" || kind === "sales" ? "financial_report" : "product_record" }, crypto.randomUUID(), setPart).done;
      const { importId } = await begin(stored.status === "stored" ? stored.documentId : stored.existing.id, kind);
      router.push(`/documents/import/${importId}`);
    } catch (failure) {
      setError((failure as Error).message);
      setPart(null);
    }
  }
  return (
    <div className="space-y-5">
      <Kinds value={kind} onValue={setKind} />
      {kind && (
        <div key={kind} className="animate-[rise_350ms_var(--curve-out)] space-y-3">
          <DropZone accept={SHEETS} multiple={false} busy={part !== null} onFiles={([file]) => file && void open(file)}>
            <span className="block font-semibold">{part === null ? `Choose your ${IMPORTS[kind].title.toLowerCase()} spreadsheet, or drop it here` : part < 1 ? `Uploading, ${Math.round(part * 100)}%` : "Reading the columns"}</span>
            <span className="mt-0.5 block text-sm text-muted">Excel (.xlsx) or CSV, up to {fileSize(20 * 1024 * 1024)}. Nothing is saved until you have seen every row.</span>
          </DropZone>
          {error && <p role="alert" className="flex gap-2 rounded-control bg-danger-soft px-3 py-2 text-danger"><Icon name="alert" className="mt-0.5 size-4" />{error}</p>}
          <p className="text-muted">No spreadsheet yet? <a href={`/api/imports/template/${kind}`} download className="font-semibold text-brand hover:underline">Download one to fill in</a>, with the right headings.</p>
        </div>
      )}
    </div>
  );
}

/** The same, for a spreadsheet that is already in the vault. */
export function StartImport({ documentId }: { documentId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<ImportKind | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function start() {
    setBusy(true);
    setError(null);
    try {
      const { importId } = await begin(documentId, kind!);
      router.push(`/documents/import/${importId}`);
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  }
  return (
    <>
      <Button icon="table" onClick={() => setOpen(true)}>Import</Button>
      <Sheet open={open} onOpenChange={setOpen} title="Import from this file" description="You see every row before anything is saved." footer={<>{error && <p role="alert" className="mb-3 text-sm text-danger">{error}</p>}<Button size="lg" variant="primary" className="w-full" disabled={!kind} busy={busy} onClick={start}>Continue</Button></>}>
        <Kinds value={kind} onValue={setKind} />
      </Sheet>
    </>
  );
}
