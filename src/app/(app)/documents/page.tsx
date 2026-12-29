import type { Metadata } from "next";
import Link from "next/link";
import { DropAnywhere } from "@/components/documents/upload";
import { VaultList, type VaultRow } from "@/components/documents/vault";
import { OpenEntry } from "@/components/entry/open-entry";
import { Notice } from "@/components/entry/parts";
import { Page } from "@/components/shell/page";
import { ButtonLink } from "@/components/ui/button";
import { Card, PageHeader } from "@/components/ui/card";
import { Icon } from "@/components/icons";
import { storeName } from "@/components/documents/look";
import { Empty } from "@/components/ui/states";
import { Pager, UrlFilters, UrlPeriod, UrlSelect } from "@/components/ui/url-filters";
import { hasRole, today } from "@/core/context";
import { runQuery } from "@/core/operations";
import { CATEGORIES, STATUS_LABELS } from "@/documents/categories";
import { documentSearchStatus } from "@/modules/document-index";
import { documentOverview, listDocuments } from "@/modules/documents";
import { storageStatus } from "@/storage";
import { documentFilters, pageOf } from "../../filters";
import { pageCtx } from "../../page-context";
import { PERIODS } from "../../period";

export const metadata: Metadata = { title: "Documents" };

const STATUSES = ["awaiting_review", "queued", "processing", "uploaded", "approved", "linked", "failed"] as const;

export default async function DocumentsPage({ searchParams }: PageProps<"/documents">) {
  const ctx = await pageCtx();
  const params = await searchParams;
  const isManager = hasRole(ctx.role, "manager");
  const filters = documentFilters(params, ctx);
  const [found, overview, search] = await Promise.all([
    runQuery(ctx, listDocuments, { ...filters, page: pageOf(params.page), pageSize: 25 }) as unknown as Promise<{ rows: VaultRow[]; total: number; page: number; pageSize: number }>,
    runQuery(ctx, documentOverview, {}) as unknown as Promise<{ total: number; byCategory: Record<string, number>; byStatus: Record<string, number>; archived: number; custom: { id: string; name: string }[] }>,
    runQuery(ctx, documentSearchStatus, {}) as Promise<{ on: boolean; counts: { indexed: number; waiting: number; processing: number; failed: number } }>,
  ]);
  const storage = storageStatus();
  const active = ["category", "status", "origin", "period", "sort", "show", "customer", "supplier"].filter((name) => params[name]).length;
  const categories = [...CATEGORIES.map((item) => ({ value: item.key as string, label: item.label as string })), ...overview.custom.map((item) => ({ value: item.id, label: item.name }))];
  const filled = categories.filter((item) => overview.byCategory[item.value]).sort((a, b) => overview.byCategory[b.value]! - overview.byCategory[a.value]!).slice(0, 8);
  const review = overview.byStatus.awaiting_review ?? 0;
  return (
    <Page>
      <DropAnywhere>
        <PageHeader title="Documents" note="Invoices, receipts, contracts and statements, kept with the records they belong to.">
          {isManager && <ButtonLink href="/documents/import" icon="table">Import a spreadsheet</ButtonLink>}
          <ButtonLink href="/documents/search" icon="search">Search inside</ButtonLink>
          <OpenEntry entry={{ kind: "upload" }} variant="primary" icon="upload" disabled={!storage.ready}>Add documents</OpenEntry>
        </PageHeader>
        {!storage.ready && <div className="mb-4"><Notice>File storage is not set up on this server, so nothing can be uploaded yet.</Notice></div>}
        {storage.ready && !storage.durable && isManager && (
          <div className="mb-4"><Notice>Files are kept on this server&rsquo;s own disk until Box is connected. Keep your originals as well.</Notice></div>
        )}
        {storage.ready && storage.name && overview.total > 0 && (
          <p className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
            {storage.durable && <span className="inline-flex items-center gap-1.5"><Icon name="documents" className="size-4" />New files are kept in {storeName(storage.name)}</span>}
            <span className={`inline-flex items-center gap-1.5 ${search.counts.failed && search.on ? "text-danger" : ""}`}><Icon name="search" className="size-4" />{search.on ? `${search.counts.indexed} indexed${search.counts.waiting + search.counts.processing ? `, ${search.counts.waiting + search.counts.processing} waiting` : ""}${search.counts.failed ? `, ${search.counts.failed} failed` : ""}` : "Searched by words, not by meaning"}</span>
            {isManager && <Link href="/settings/connections" className="inline-flex min-h-9 items-center font-semibold text-brand hover:underline pointer-coarse:min-h-11">Connections</Link>}
          </p>
        )}
        {review > 0 && params.status !== "awaiting_review" && (
          <Link href="/documents?status=awaiting_review" className="rise press mb-4 flex items-center justify-between gap-3 rounded-card border border-(--slip-line) bg-(--slip) px-4 py-3 font-semibold">
            {review === 1 ? "1 document was read and needs your check" : `${review} documents were read and need your check`}
            <span className="text-brand">Check {review === 1 ? "it" : "them"}</span>
          </Link>
        )}
        {filled.length > 1 && (
          <nav aria-label="Categories" className="-mx-4 mb-4 flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
            {filled.map((item, index) => (
              <Link key={item.value} href={params.category === item.value ? "/documents" : `/documents?category=${item.value}`} aria-current={params.category === item.value ? "true" : undefined} style={{ "--i": index } as React.CSSProperties}
                className={`rise press min-w-36 shrink-0 snap-start rounded-card border px-4 py-3 ${params.category === item.value ? "border-brand bg-brand-soft text-brand" : "border-line bg-surface hover:border-line-strong"}`}>
                <span className="figures block text-xl">{overview.byCategory[item.value]}</span>
                <span className="block text-sm text-pretty">{item.label}</span>
              </Link>
            ))}
          </nav>
        )}
        {overview.total + overview.archived > 0 && (
          <UrlFilters search="Name, number, or words inside" count={active}>
            <UrlSelect name="category" label="Category" options={[{ value: "", label: "Every category" }, ...categories]} />
            <UrlSelect name="status" label="Status" options={[{ value: "", label: "Any status" }, ...STATUSES.map((value) => ({ value, label: STATUS_LABELS[value] }))]} />
            <UrlSelect name="origin" label="From" options={[{ value: "", label: "Anywhere" }, { value: "uploaded", label: "Uploaded" }, { value: "generated", label: "Made here" }]} />
            <UrlPeriod options={[{ value: "all", label: "Any date added" }, ...PERIODS]} fallback="all" today={today(ctx.business.timezone)} />
            <UrlSelect name="sort" label="Order" options={[{ value: "", label: "Newest first" }, { value: "oldest", label: "Oldest first" }, { value: "name", label: "Name" }, { value: "date", label: "Date on it" }, { value: "largest", label: "Largest" }]} />
            <UrlSelect name="show" label="Show" options={[{ value: "", label: "In use" }, { value: "archived", label: `Archived (${overview.archived})` }]} />
          </UrlFilters>
        )}
        <Card flush order={1}>
          {found.rows.length > 0 ? <VaultList key={JSON.stringify(filters) + found.page} rows={found.rows} archived={filters.archived} indexing={search.on} />
            : active || filters.search ? <Empty icon="search" title="No documents match" action={filters.search ? <ButtonLink href={`/documents/search?q=${encodeURIComponent(filters.search)}`} icon="search">Search inside documents</ButtonLink> : undefined} />
            : (
              <Empty icon="documents" title="No documents yet" action={<OpenEntry entry={{ kind: "upload" }} variant="primary" disabled={!storage.ready}>Add the first one</OpenEntry>}>
                Drop a supplier&rsquo;s invoice, a receipt or a contract here. TILLWISE reads what it can and asks you to check it.
              </Empty>
            )}
          <Pager total={found.total} page={found.page} pageSize={found.pageSize} />
        </Card>
      </DropAnywhere>
    </Page>
  );
}
