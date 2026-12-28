"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { command } from "@/client/api";
import { Mark } from "@/components/brand";
import { EntrySheet, Notice } from "@/components/entry/parts";
import { Icon } from "@/components/icons";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CONTROL, SelectField } from "@/components/ui/field";
import { Segmented } from "@/components/ui/segmented";
import { Chip, Empty } from "@/components/ui/states";
import { Pager } from "@/components/ui/url-filters";
import type { Problem, RowStatus } from "@/imports/check";
import { IMPORTS } from "@/imports/fields";
import type { ImportKind, ImportSettings } from "@/imports/types";

export interface ImportView {
  id: string;
  kind: ImportKind;
  status: "draft" | "imported" | "discarded";
  document: { id: string; title: string; fileName: string };
  settings: ImportSettings;
  columns: { index: number; heading: string; samples: string[] }[];
  sheets: { index: number; name: string; rows: number }[];
  firstRows: string[][];
  summary: { created: number; updated: number; duplicates: number; errors: number; excluded: number; rows: number } | null;
  version: string | null;
  counts: Record<RowStatus, number> | null;
  missing: string[];
  records: number;
  rows: { number: number; values: Record<string, string>; status: RowStatus; problems: Problem[]; group?: number }[];
  total: number;
  page: number;
  pageSize: number;
}

const STATES: Record<RowStatus, { label: string; tone: "ok" | "brand" | "warn" | "danger" | "neutral" }> = {
  ready: { label: "Ready", tone: "ok" },
  update: { label: "Will update", tone: "brand" },
  duplicate: { label: "Already here", tone: "warn" },
  error: { label: "Needs fixing", tone: "danger" },
  excluded: { label: "Left out", tone: "neutral" },
};
const plural = (count: number, kind: ImportKind) => `${count.toLocaleString("en")} ${count === 1 ? IMPORTS[kind].one : IMPORTS[kind].many}`;

export function ImportWizard({ view, step, show }: { view: ImportView; step: "columns" | "check"; show: string }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const [refreshing, start] = useTransition();
  const busy = saving || refreshing;
  const path = `/documents/import/${view.id}`;
  async function change(input: object) {
    setSaving(true);
    try {
      await command("update_import", { importId: view.id, ...input }, crypto.randomUUID());
      start(() => router.refresh());
      return true;
    } catch (failure) {
      toast.error((failure as Error).message);
      return false;
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <ol aria-label="Steps" className="mb-5 flex items-center gap-2 text-sm font-semibold sm:gap-3">
        {["File", "Columns", "Check", "Done"].map((name, index) => {
          const at = step === "columns" ? 1 : 2;
          return (
            <li key={name} aria-current={index === at ? "step" : undefined} className={`flex items-center gap-2 ${index <= at ? "text-ink" : "text-muted"}`}>
              {index > 0 && <span aria-hidden className={`h-px w-4 sm:w-8 ${index <= at ? "bg-brand" : "bg-line-strong/50"}`} />}
              <span className={`flex size-6 items-center justify-center rounded-full text-xs ${index < at ? "bg-brand text-on-brand" : index === at ? "bg-brand-soft text-brand ring-2 ring-brand" : "bg-sunken"}`}>{index < at ? <Icon name="check" className="size-3.5" /> : index + 1}</span>
              <span className={index === at ? "" : "max-sm:sr-only"}>{name}</span>
            </li>
          );
        })}
        {busy && <Mark busy className="ml-auto size-5 text-brand" />}
      </ol>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={step} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16, transition: { duration: 0.12 } }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }} aria-busy={busy}>
          {step === "columns" ? <Columns view={view} change={change} busy={busy} next={`${path}?step=check`} /> : <Check view={view} change={change} busy={busy} show={show} path={path} />}
        </motion.div>
      </AnimatePresence>
    </>
  );
}

function Columns({ view, change, busy, next }: { view: ImportView; change: (input: object) => Promise<boolean>; busy: boolean; next: string }) {
  const { settings, kind } = view;
  const { fields } = IMPORTS[kind];
  const [mapping, setMapping] = useState(settings.mapping);
  const server = useRef(settings.mapping);
  // Another sheet or heading row comes back with other columns.
  if (server.current !== settings.mapping) {
    server.current = settings.mapping;
    if (JSON.stringify(settings.mapping) !== JSON.stringify(mapping)) setMapping(settings.mapping);
  }
  const map = (field: string, column: string) => {
    const changed = { ...mapping };
    if (column === "") delete changed[field];
    else changed[field] = Number(column);
    setMapping(changed);
    void change({ mapping: changed });
  };
  const missing = fields.filter((field) => field.required && mapping[field.key] === undefined);
  const used = new Set(Object.values(mapping));
  const unused = view.columns.filter((column) => !used.has(column.index) && column.samples.length);
  return (
    <div className="grid gap-4">
      <Card title="Where are the headings?" flush>
        <div className="flex flex-wrap items-end gap-3 px-4 pb-3 sm:px-5">
          {view.sheets.length > 1 && (
            <SelectField label="Sheet" wrap="w-full sm:w-64" value={settings.sheet} disabled={busy} onChange={(event) => void change({ sheet: Number(event.target.value) })}>
              {view.sheets.map((sheet) => <option key={sheet.index} value={sheet.index}>{sheet.name} ({sheet.rows} rows)</option>)}
            </SelectField>
          )}
          <p className="text-sm text-muted">Tap the row that names the columns. Everything under it is read as {IMPORTS[kind].many}.</p>
        </div>
        <div className="overflow-x-auto border-t border-line">
          <table className="min-w-full text-sm">
            <tbody>
              {view.firstRows.map((row, index) => {
                const heading = index === settings.headerRow;
                return (
                  <tr key={index} onClick={() => !heading && !busy && void change({ headerRow: index })} className={`cursor-pointer border-b border-line last:border-0 ${heading ? "bg-brand-soft font-semibold text-brand" : index < settings.headerRow ? "text-muted line-through decoration-line-strong/50" : "hover:bg-page"}`}>
                    <td className="py-1.5 pl-4 sm:pl-5"><input type="radio" name="heading" aria-label={`Row ${index + 1} has the headings`} checked={heading} disabled={busy} onChange={() => void change({ headerRow: index })} className="size-4 align-middle accent-(--brand)" /></td>
                    {row.map((cell, column) => <td key={column} className="max-w-44 truncate px-3 py-2 whitespace-nowrap">{cell}</td>)}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title="Match your columns">
        <p className="mb-4 text-muted">These were matched from your headings. Change any that are wrong.</p>
        <ul className="grid gap-x-6 gap-y-4 @2xl:grid-cols-2">
          {fields.map((field) => {
            const column = view.columns.find((item) => item.index === mapping[field.key]);
            return (
              <li key={field.key}>
                <SelectField
                  label={`${field.label}${field.required ? "" : " (optional)"}`}
                  value={mapping[field.key] ?? ""}
                  onChange={(event) => map(field.key, event.target.value)}
                  hint={column ? (column.samples.length ? `Such as ${column.samples.join(", ").slice(0, 80)}` : "This column is empty") : field.required ? <span className="font-semibold text-danger">Choose the column that holds it</span> : field.hint}
                >
                  <option value="">Not in this file</option>
                  {view.columns.map((item) => <option key={item.index} value={item.index}>{item.heading}</option>)}
                </SelectField>
              </li>
            );
          })}
        </ul>
        {unused.length > 0 && <p className="mt-4 flex gap-2 text-sm text-warn"><Icon name="alert" className="mt-0.5 size-4" /><span>Not used from your file: {unused.map((column) => column.heading).join(", ")}. Choose a place for them above if you need them.</span></p>}
        {mapping.date !== undefined && (
          <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-line pt-4">
            <span className="font-semibold">Dates like 03/04/2026 mean</span>
            <Segmented label="Date order" value={settings.dateOrder} onChange={(dateOrder) => void change({ dateOrder })} options={[{ value: "dmy", label: "3 April" }, { value: "mdy", label: "March 4" }]} />
          </div>
        )}
        {kind === "products" && (
          <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-line pt-4">
            <span className="font-semibold">Products you already have</span>
            <Segmented label="Products you already have" value={settings.onDuplicate} onChange={(onDuplicate) => void change({ onDuplicate })} options={[{ value: "skip", label: "Leave as they are" }, { value: "update", label: "Update them" }]} />
            {settings.onDuplicate === "update" && <p className="basis-full text-sm text-muted">Names, codes, categories and prices change. Stock never does: use a stock count for that.</p>}
          </div>
        )}
      </Card>
      <div className="flex flex-wrap items-center justify-end gap-3">
        {missing.length > 0 && <p className="text-sm text-danger">Still needed: {missing.map((field) => field.label.toLowerCase()).join(", ")}</p>}
        {missing.length ? <Button variant="primary" size="lg" disabled>Check the rows</Button> : <ButtonLink href={next} variant="primary" size="lg">Check the rows</ButtonLink>}
      </div>
    </div>
  );
}

function Check({ view, change, busy, show, path }: { view: ImportView; change: (input: object) => Promise<boolean>; busy: boolean; show: string; path: string }) {
  const { counts, kind } = view;
  const [confirming, setConfirming] = useState(false);
  const fields = IMPORTS[kind].fields.filter((field) => view.settings.mapping[field.key] !== undefined);
  if (!counts || view.missing.length) return <Empty icon="table" title="Some columns are still needed" action={<ButtonLink href={path}>Match columns</ButtonLink>}>{view.missing.join(", ")}</Empty>;
  const all = Object.values(counts).reduce((sum, count) => sum + count, 0);
  const tabs = [{ key: "all", label: "All rows", count: all }, ...(Object.keys(STATES) as RowStatus[]).map((key) => ({ key: key as string, label: STATES[key].label, count: counts[key] }))].filter((tab) => tab.key === "all" || tab.count > 0 || tab.key === show);
  const left = counts.error + counts.duplicate + counts.excluded;
  return (
    <>
      <nav aria-label="Rows to show" className="mb-4 grid grid-cols-2 gap-2 @xl:flex">
        {tabs.map((tab) => (
          <Link key={tab.key} href={`${path}?step=check${tab.key === "all" ? "" : `&show=${tab.key}`}`} scroll={false} aria-current={show === tab.key ? "true" : undefined} className={`press min-w-32 rounded-card border px-4 py-3 ${show === tab.key ? "border-brand bg-brand-soft" : "border-line bg-surface hover:border-line-strong"}`}>
            <span className={`figures block text-2xl ${tab.key === "error" ? "text-danger" : ""}`}>{tab.count.toLocaleString("en")}</span>
            <span className="block text-sm text-muted">{tab.label}</span>
          </Link>
        ))}
      </nav>
      <Card
        flush
        title={show === "all" ? "Your rows" : STATES[show as RowStatus]?.label}
        action={
          <span className="flex gap-2">
            {left > 0 && <a href={`/api/imports/${view.id}/errors`} download className="press inline-flex h-9 items-center rounded-control border border-line bg-raised px-3 text-sm font-semibold hover:border-line-strong pointer-coarse:h-11">Problem list</a>}
            {counts.duplicate > 0 && show === "duplicate" && <Button size="sm" disabled={busy} onClick={() => void change({ exclude: view.rows.filter((row) => row.status === "duplicate").map((row) => row.number) })}>Leave these out</Button>}
          </span>
        }
      >
        {view.rows.length === 0 ? <Empty icon="check" title="Nothing here" /> : (
          <ul className="divide-y divide-line border-t border-line">
            {view.rows.map((row) => <Row key={row.number} row={row} fields={fields} kind={kind} busy={busy} change={change} />)}
          </ul>
        )}
        <Pager total={view.total} page={view.page} pageSize={view.pageSize} />
      </Card>
      <div className="sticky bottom-[calc(var(--tabbar)+0.5rem)] z-20 mt-4 flex flex-wrap items-center gap-3 rounded-card border border-line bg-raised p-3 pl-4 shadow-pop md:bottom-3">
        <p className="mr-auto min-w-0 text-sm"><span className="block font-semibold">{view.records ? `${plural(view.records, kind)} ready` : "Nothing is ready yet"}</span>{left > 0 && <span className="text-muted">{left} {left === 1 ? "row stays" : "rows stay"} out</span>}</p>
        <ButtonLink href={path}>Back</ButtonLink>
        <Button variant="primary" disabled={!view.records || busy} onClick={() => setConfirming(true)}>Import</Button>
      </div>
      <Confirm view={view} open={confirming} close={() => setConfirming(false)} left={left} path={path} />
    </>
  );
}

function Row({ row, fields, kind, busy, change }: { row: ImportView["rows"][number]; fields: { key: string; label: string; type: string }[]; kind: ImportKind; busy: boolean; change: (input: object) => Promise<boolean> }) {
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState(row.values);
  const state = STATES[row.status];
  const bad = new Set(row.problems.map((problem) => problem.field));
  const [first, ...rest] = fields.filter((field) => row.values[field.key]);
  return (
    <li className="px-4 py-3 sm:px-5">
      <div className="grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-start gap-x-3 @2xl:grid-cols-[2rem_minmax(0,1fr)_auto_auto]">
        <span className="mt-0.5 w-full shrink-0 text-right text-sm text-muted tabular-nums">{row.number}</span>
        <div className="min-w-0 flex-1">
          <p className="font-medium break-words">{first ? row.values[first.key] : <span className="text-muted">Empty</span>}{row.group && row.group !== row.number && <span className="font-normal text-muted">, same sale as row {row.group}</span>}</p>
          <p className="text-sm break-words text-muted">{rest.map((field) => `${field.label}: ${row.values[field.key]}`).join(" · ")}</p>
          {row.problems.map((problem, index) => <p key={index} className={`mt-1 flex gap-1.5 text-sm ${row.status === "error" ? "text-danger" : "text-warn"}`}><Icon name="alert" className="mt-0.5 size-4" />{problem.text}</p>)}
        </div>
        <Chip tone={state.tone}>{state.label}</Chip>
          <span className="col-start-2 mt-2 -ml-px flex gap-1 @2xl:col-start-4 @2xl:mt-0">
            {row.status === "duplicate" && <Button size="sm" disabled={busy} onClick={() => void change({ allow: [row.number] })}>{kind === "sales" || kind === "expenses" ? "Not the same" : "Add anyway"}</Button>}
            {(row.status === "error" || row.status === "ready") && !editing && <Button size="sm" variant={row.status === "error" ? "secondary" : "ghost"} disabled={busy} onClick={() => { setValues(row.values); setEditing(true); }}>{row.status === "error" ? "Fix" : "Edit"}</Button>}
            {row.status === "excluded" ? <Button size="sm" disabled={busy} onClick={() => void change({ include: [row.number] })}>Put back</Button> : <Button size="sm" variant="ghost" disabled={busy} onClick={() => void change({ exclude: [row.number] })}>Leave out</Button>}
          </span>
      </div>
      <AnimatePresence initial={false}>
        {editing && (
          <motion.form
            initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }} className="overflow-hidden"
            onSubmit={async (event) => {
              event.preventDefault();
              const changed = Object.fromEntries(Object.entries(values).filter(([key, value]) => value !== (row.values[key] ?? "")));
              if (!Object.keys(changed).length || (await change({ correct: { row: row.number, values: changed } }))) setEditing(false);
            }}
          >
            <div className="grid grid-cols-2 gap-3 pt-3 pl-9 @2xl:grid-cols-3 @2xl:pl-11">
              {fields.map((field) => (
                <label key={field.key} className="min-w-0 text-sm">
                  <span className={`mb-1 block font-medium ${bad.has(field.key) ? "text-danger" : "text-muted"}`}>{field.label}</span>
                  <input value={values[field.key] ?? ""} maxLength={1000} onChange={(event) => setValues({ ...values, [field.key]: event.target.value })} className={`${CONTROL} ${bad.has(field.key) ? "border-danger!" : ""}`} />
                </label>
              ))}
              <span className="col-span-full flex gap-2 pb-1"><Button type="submit" variant="primary" size="sm" busy={busy}>Save</Button><Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button></span>
            </div>
          </motion.form>
        )}
      </AnimatePresence>
    </li>
  );
}

const EFFECT: Record<ImportKind, string> = {
  products: "They join your catalogue with their opening stock. No account balance changes.",
  opening_stock: "The counts become the stock of these products. No account balance changes.",
  customers: "They join your customer list. Nobody is contacted.",
  suppliers: "They join your supplier list. Nobody is contacted.",
  sales: "They count in reports and in what customers owe. Stock and account balances stay as they are.",
  expenses: "They count in reports. Account balances stay as they are.",
};

function Confirm({ view, open, close, left, path }: { view: ImportView; open: boolean; close: () => void; left: number; path: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const attempt = useRef({ version: "", key: "" });
  async function run() {
    // The same import sent twice, by a slow network or a second tap, is saved once.
    if (attempt.current.version !== view.version) attempt.current = { version: view.version!, key: crypto.randomUUID() };
    setBusy(true);
    setError(null);
    try {
      const outcome = await command("run_import", { importId: view.id, version: view.version }, attempt.current.key);
      if (outcome.status === "executed") toast.success("Imported", { description: outcome.summary });
      else toast("Waiting for approval", { description: `${outcome.summary}. ${outcome.reason}.` });
      close();
      router.push(path);
      router.refresh();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <EntrySheet open={open} close={close} title={`Import ${plural(view.records, view.kind)}?`} submitLabel={`Import ${plural(view.records, view.kind)}`} busy={busy} error={error} onSubmit={run}>
      <p>{EFFECT[view.kind]}</p>
      {left > 0 && <Notice>{left} {left === 1 ? "row is" : "rows are"} left out: {[view.counts!.error && `${view.counts!.error} with a problem`, view.counts!.duplicate && `${view.counts!.duplicate} already here`, view.counts!.excluded && `${view.counts!.excluded} by you`].filter(Boolean).join(", ")}. You can download the list afterwards.</Notice>}
      <p className="text-sm text-muted">Everything is saved together or not at all.</p>
    </EntrySheet>
  );
}
