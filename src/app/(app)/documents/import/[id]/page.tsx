import type { Metadata } from "next";
import { OpenEntry } from "@/components/entry/open-entry";
import { ImportWizard, type ImportView } from "@/components/imports/wizard";
import { Page } from "@/components/shell/page";
import { ButtonLink } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { Back } from "@/components/ui/facts";
import { Chip } from "@/components/ui/states";
import { Pager } from "@/components/ui/url-filters";
import { IMPORTS } from "@/imports/fields";
import type { ImportKind } from "@/imports/types";
import { getImport } from "@/modules/imports";
import { managerCtx } from "../../../../page-context";
import { pageOf } from "../../../../filters";
import { readOr404 } from "../../../../page-query";

export const metadata: Metadata = { title: "Import" };

const SHOWS = ["ready", "update", "duplicate", "error", "excluded"];
const PLACES: Record<ImportKind, { href: string; label: string }> = {
  products: { href: "/inventory", label: "See your products" }, opening_stock: { href: "/inventory/movements", label: "See your stock" }, customers: { href: "/customers", label: "See your customers" },
  suppliers: { href: "/suppliers", label: "See your suppliers" }, sales: { href: "/transactions", label: "See your transactions" }, expenses: { href: "/finance/expenses", label: "See your expenses" },
};

export default async function ImportDetailPage({ params, searchParams }: PageProps<"/documents/import/[id]">) {
  const ctx = await managerCtx();
  const asked = await searchParams;
  const show = SHOWS.includes(asked.show as string) ? (asked.show as string) : "all";
  const view = await readOr404<ImportView>(ctx, getImport, { importId: (await params).id, show, page: pageOf(asked.page), pageSize: 25 });
  const { title, one, many } = IMPORTS[view.kind];
  const { summary } = view;
  const left = summary ? summary.errors + summary.excluded : 0;
  return (
    <Page>
      <Back href="/documents/import">Imports</Back>
      <PageHeader title={`Import ${title.toLowerCase()}`} note={`From ${view.document.fileName}`}>
        {view.status === "draft" && <OpenEntry variant="ghost" entry={{ kind: "confirm", command: "discard_import", input: { importId: view.id }, title: "Give up on this import?", note: "Nothing from it has been saved. The file stays in your documents.", label: "Discard", danger: true }}>Discard</OpenEntry>}
      </PageHeader>
      {view.status === "discarded" && <Card><p className="mb-3">This import was discarded. Nothing from it was saved.</p><ButtonLink href="/documents/import">Start another</ButtonLink></Card>}
      {view.status === "draft" && <ImportWizard view={view} step={asked.step === "check" ? "check" : "columns"} show={show} />}
      {view.status === "imported" && summary && (
        <div className="grid gap-4">
          <Card title="Imported" action={<Chip tone="ok" icon="check">Saved</Chip>}>
            <dl className="grid grid-cols-2 gap-4 @2xl:grid-cols-4">
              {[[summary.created, `new ${summary.created === 1 ? one : many}`], [summary.updated, "updated"], [summary.duplicates, summary.duplicates === 1 ? "row already here" : "rows already here"], [left, left === 1 ? "row left out" : "rows left out"]].map(([count, label]) => (
                <div key={label}><dd className="figures text-3xl">{count!.toLocaleString("en")}</dd><dt className="text-sm text-muted">{label}</dt></div>
              ))}
            </dl>
            <div className="mt-5 flex flex-wrap gap-2">
              <ButtonLink href={PLACES[view.kind].href} variant="primary">{PLACES[view.kind].label}</ButtonLink>
              {summary.duplicates + summary.errors + summary.excluded > 0 && <a href={`/api/imports/${view.id}/errors`} download className="press inline-flex h-11 items-center rounded-control border border-line bg-raised px-4 font-semibold hover:border-line-strong">Download what was left out</a>}
              <ButtonLink href={`/documents/${view.document.id}`}>Open the file</ButtonLink>
            </div>
          </Card>
          <Card title="Every row" flush>
            <ul className="divide-y divide-line">
              {view.rows.map((row) => (
                <li key={row.number} className="flex items-start justify-between gap-4 px-4 py-2.5 sm:px-5">
                  <span className="min-w-0"><span className="font-medium">Row {row.number}</span>{row.problems.map((problem, index) => <span key={index} className="block text-sm text-muted">{problem.text}</span>)}</span>
                  <Chip tone={row.status === "ready" || row.status === "update" ? "ok" : row.status === "duplicate" ? "warn" : "neutral"}>{{ ready: "Added", update: "Updated", duplicate: "Already here", excluded: "Left out", error: "Left out" }[row.status]}</Chip>
                </li>
              ))}
            </ul>
            <Pager total={view.total} page={view.page} pageSize={view.pageSize} />
          </Card>
        </div>
      )}
    </Page>
  );
}
