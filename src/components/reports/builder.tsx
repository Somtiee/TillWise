"use client";

import { useEffect, useState } from "react";
import { More } from "@/components/entry/parts";
import { useList, useQuery } from "@/components/entry/use-entry";
import { useUi } from "@/components/shell/ui-state";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SelectField, TextField } from "@/components/ui/field";
import { Segmented } from "@/components/ui/segmented";
import { Empty, Skeleton } from "@/components/ui/states";
import { DEFAULT_OPTIONS, type ReportKind, type ReportOptions, type ReportParams, reportSpec } from "@/reports/catalogue";
import type { ReportDoc } from "@/reports/doc";
import { useMakeReport } from "./make-paper";
import { ReportSheet } from "./sheet";

interface Preview { doc: ReportDoc; outline: { key: string; title: string; columns: { key: string; label: string }[] }[]; hasSummary: boolean }
interface Named { id: string; name: string }
export interface Quick { value: string; label: string; from: string; to: string }

/** Choices on one side and the report itself on the other, drawn from the records as they are now. */
export function ReportBuilder({ kind, start, quick, logoUrl }: { kind: ReportKind; start: ReportParams; quick: Quick[]; logoUrl: string | null }) {
  const { session } = useUi();
  const spec = reportSpec(kind);
  const { needs, offers = [] } = spec;
  const wants = (name: string) => (needs as string[]).includes(name) || (offers as string[]).includes(name);
  const [params, setParams] = useState<ReportParams>(start);
  const [options, setOptions] = useState<ReportOptions>(DEFAULT_OPTIONS);
  const set = (change: ReportParams) => setParams({ ...params, ...change });
  const customers = useList<Named>(wants("customer") ? "list_customers" : null, { limit: 100 }).rows;
  const suppliers = useList<Named>(wants("supplier") ? "list_suppliers" : null, { limit: 100 }).rows;
  const productCategories = useList<Named>(wants("productCategory") ? "list_product_categories" : null).rows;
  const expenseCategories = useList<Named>(wants("expenseCategory") ? "list_expense_categories" : null).rows;
  const quotations = useList<{ id: string; supplier: Named; quotedOn: string; total: { display: string } }>(wants("quotations") ? "list_quotations" : null).rows;
  const lacking = needs.includes("customer") && !params.customerId ? "Choose a customer to see their statement." : needs.includes("supplier") && !params.supplierId ? "Choose a supplier to see their statement." : needs.includes("quotations") && (params.quotationIds?.length ?? 0) < 2 ? "Choose two or more quotations." : null;
  const [asked, setAsked] = useState({ params, options });
  useEffect(() => {
    const timer = setTimeout(() => setAsked({ params, options }), 250);
    return () => clearTimeout(timer);
  }, [params, options]);
  const clean = Object.fromEntries(Object.entries(asked.params).filter(([, value]) => value));
  const { data, error } = useQuery<Preview>(lacking ? null : "preview_report", { kind, params: clean, options: asked.options });
  const { make, busy } = useMakeReport();
  const chosen = quick.find((item) => item.from === params.from && item.to === params.to)?.value ?? "custom";
  const hide = (list: "hiddenSections" | "hiddenColumns", key: string, shown: boolean) => setOptions({ ...options, [list]: shown ? options[list].filter((item) => item !== key) : [...options[list], key] });
  const Box = ({ list, name, label }: { list: "hiddenSections" | "hiddenColumns"; name: string; label: string }) => (
    <label className="flex min-h-9 cursor-pointer items-center gap-2.5 pointer-coarse:min-h-11"><input type="checkbox" checked={!options[list].includes(name)} onChange={(event) => hide(list, name, event.target.checked)} className="size-4.5 accent-(--brand)" />{label}</label>
  );
  const choose = (label: string, value: string | undefined, rows: Named[] | null, onValue: (value: string) => void, none: string, required: boolean) => (
    <SelectField label={label} value={value ?? ""} onChange={(event) => onValue(event.target.value)}>
      <option value="" disabled={required}>{rows ? none : "Loading"}</option>
      {rows?.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
    </SelectField>
  );
  return (
    <div className="grid items-start gap-4 @4xl:grid-cols-[20rem_minmax(0,1fr)]">
      <Card title="What to include" className="@4xl:sticky @4xl:top-[calc(var(--topbar)+1rem)]">
        <div className="space-y-4">
          <p className="text-sm text-muted">For <span className="font-semibold text-ink">{session.businessName}</span>. Switch business from the menu to report on another.</p>
          {needs.includes("day") && <TextField label="Day" type="date" value={params.from ?? session.today} max={session.today} onChange={(event) => event.target.value && set({ from: event.target.value, to: event.target.value })} />}
          {needs.includes("period") && (
            <>
              <SelectField label="Period" value={chosen} onChange={(event) => { const item = quick.find((option) => option.value === event.target.value); if (item) set({ from: item.from, to: item.to }); }}>
                {quick.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                {chosen === "custom" && <option value="custom">Chosen dates</option>}
              </SelectField>
              <div className="grid grid-cols-2 gap-3">
                <TextField label="From" type="date" value={params.from ?? ""} max={params.to ?? session.today} onChange={(event) => event.target.value && set({ from: event.target.value })} />
                <TextField label="To" type="date" value={params.to ?? ""} min={params.from} max={session.today} onChange={(event) => event.target.value && set({ to: event.target.value })} />
              </div>
            </>
          )}
          {wants("customer") && choose("Customer", params.customerId, customers, (customerId) => set({ customerId }), needs.includes("customer") ? "Choose one" : "Everyone", needs.includes("customer"))}
          {wants("supplier") && choose("Supplier", params.supplierId, suppliers, (supplierId) => set({ supplierId }), needs.includes("supplier") ? "Choose one" : "Everyone", needs.includes("supplier"))}
          {wants("productCategory") && choose("Product category", params.productCategoryId, productCategories, (productCategoryId) => set({ productCategoryId }), "Every category", false)}
          {wants("expenseCategory") && choose("Expense category", params.expenseCategory, expenseCategories, (expenseCategory) => set({ expenseCategory }), "Every category", false)}
          {wants("validUntil") && <TextField label="Prices good until" type="date" value={params.validUntil ?? ""} min={session.today} onChange={(event) => set({ validUntil: event.target.value })} />}
          {wants("quotations") && (
            <fieldset>
              <legend className="mb-1 text-sm font-semibold">Quotations</legend>
              {quotations?.length === 0 && <p className="text-sm text-muted">There are no quotations yet.</p>}
              {quotations?.map((quote) => {
                const on = params.quotationIds?.includes(quote.id) ?? false;
                return <label key={quote.id} className="flex min-h-11 cursor-pointer items-center gap-2.5"><input type="checkbox" checked={on} disabled={!on && (params.quotationIds?.length ?? 0) >= 6} onChange={() => set({ quotationIds: on ? params.quotationIds!.filter((id) => id !== quote.id) : [...(params.quotationIds ?? []), quote.id] })} className="size-4.5 accent-(--brand)" /><span className="min-w-0"><span className="block truncate">{quote.supplier.name}</span><span className="block text-sm text-muted">{quote.quotedOn}, {quote.total.display}</span></span></label>;
              })}
            </fieldset>
          )}
          {data && (
            <More label="Sections and columns">
              {data.hasSummary && <Box list="hiddenSections" name="summary" label="Headline figures" />}
              {data.outline.map((section) => (
                <div key={section.key}>
                  <Box list="hiddenSections" name={section.key} label={section.title} />
                  {!options.hiddenSections.includes(section.key) && section.columns.length > 2 && <div className="ml-7 grid grid-cols-2 gap-x-3 text-sm text-muted">{section.columns.slice(1).map((column) => <Box key={column.key} list="hiddenColumns" name={`${section.key}.${column.key}`} label={column.label} />)}</div>}
                </div>
              ))}
            </More>
          )}
          <More label="Dates and money">
            <SelectField label="Dates look like" value={options.dateStyle} onChange={(event) => setOptions({ ...options, dateStyle: event.target.value as ReportOptions["dateStyle"] })}>
              <option value="long">28 Dec 2026</option><option value="numeric">28/12/2026</option><option value="iso">2026-12-28</option>
            </SelectField>
            <div>
              <p className="mb-1.5 text-sm font-semibold">Money shows</p>
              <Segmented label="Money shows" className="w-full" value={options.moneyStyle} onChange={(moneyStyle) => setOptions({ ...options, moneyStyle })} options={[{ value: "symbol", label: "Sign" }, { value: "code", label: session.currency }, { value: "plain", label: "Number" }]} />
            </div>
          </More>
          <Button variant="primary" size="lg" className="w-full" busy={busy} disabled={Boolean(lacking) || !data} onClick={() => make(kind, Object.fromEntries(Object.entries(params).filter(([, value]) => value)), options)}>Make {spec.group === "Papers" ? spec.title.toLowerCase() : "report"}</Button>
          <p className="text-sm text-muted">It is kept with a number, and you can download it as PDF, Excel or CSV.</p>
        </div>
      </Card>
      <div aria-live="polite" aria-busy={!lacking && !data}>
        {lacking ? <Card><Empty icon="reports" title={lacking} /></Card>
          : error ? <Card><Empty icon="alert" title={error} /></Card>
          : data ? <div className="animate-[fade_300ms]"><ReportSheet doc={data.doc} stamp={null} options={options} logoUrl={logoUrl} /></div>
          : <div role="status" aria-label="Working out the report" className="space-y-4 rounded-card border border-line bg-surface p-6"><Skeleton className="h-8 w-56" /><div className="grid grid-cols-4 gap-2">{[1, 2, 3, 4].map((item) => <Skeleton key={item} className="h-16" />)}</div>{[1, 2, 3, 4, 5, 6].map((item) => <Skeleton key={item} className="h-6" />)}</div>}
      </div>
    </div>
  );
}
