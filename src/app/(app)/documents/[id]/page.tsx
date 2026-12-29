import type { Metadata } from "next";
import Link from "next/link";
import { fullDate } from "@/components/charts/format";
import { EditDocument, ReadAgain } from "@/components/documents/edit";
import { ReviewForm } from "@/components/documents/review";
import { FIELD_LABELS, fileLook, fileSize, isSheet, storeName } from "@/components/documents/look";
import { SearchMark, StatusChip, When } from "@/components/documents/parts";
import { CheckOriginal, IndexButton } from "@/components/documents/storage";
import { Preview } from "@/components/documents/preview";
import { AttachRecord, Detach } from "@/components/documents/record-picker";
import { Watching } from "@/components/documents/watching";
import { StartImport } from "@/components/imports/start-import";
import { OpenEntry } from "@/components/entry/open-entry";
import { Notice } from "@/components/entry/parts";
import { Icon } from "@/components/icons";
import { Page } from "@/components/shell/page";
import { Card, PageHeader } from "@/components/ui/card";
import { Back, Facts } from "@/components/ui/facts";
import { hasRole } from "@/core/context";
import { type Money, money, parseAmount } from "@/core/money";
import { runQuery } from "@/core/operations";
import { type LinkType, READABLE_CATEGORIES } from "@/documents/categories";
import { EXTRACTED_FIELDS, type Extraction } from "@/documents/extraction";
import { documentSearchStatus } from "@/modules/document-index";
import { getDocument } from "@/modules/documents";
import { getPurchase } from "@/modules/suppliers";
import { pageCtx } from "../../../page-context";
import { readOr404 } from "../../../page-query";
import type { VaultRow } from "@/components/documents/vault";

export const metadata: Metadata = { title: "Document" };

type Detail = Omit<VaultRow, "links"> & {
  category: string;
  archived: boolean;
  notes: string | null;
  sha256: string;
  storage: string | null;
  storageId?: string | null;
  proposed: Extraction | null;
  reviewed: Extraction | null;
  text: string | null;
  copies: { id: string; title: string }[];
  links: { linkId: string; type: LinkType; id: string; label: string; href: string }[];
  history: { action: string; actor: string; by: string | null; details: Record<string, unknown>; at: Date }[];
};

const DONE: Record<string, string> = {
  started: "Upload started", uploaded: "Uploaded and stored", generated: "Made from your records", reading: "Reading started", read: "Read", waiting: "Waiting for something that can read pictures",
  failed: "Failed", approved: "Details checked", changed: "Details changed", linked: "Attached to a record", unlinked: "Detached from a record", archived: "Archived", restored: "Restored", moved: "Copied to another store", index_asked: "Indexing asked for", reindex_asked: "Indexing again asked for",
};
const SUPPLIER_SIDE = ["supplier_invoice", "supplier_quotation", "purchase_order", "delivery_note", "expense_receipt"];
const LIKELY: Record<string, LinkType> = { sales_invoice: "sale", sales_receipt: "sale", purchase_order: "order", supplier_quotation: "quotation", expense_receipt: "expense", product_record: "product" };

export default async function DocumentPage({ params }: PageProps<"/documents/[id]">) {
  const ctx = await pageCtx();
  const isManager = hasRole(ctx.role, "manager");
  const document = await readOr404<Detail>(ctx, getDocument, { documentId: (await params).id });
  const search = (await runQuery(ctx, documentSearchStatus, {})) as { on: boolean; allowed: boolean };
  const found = document.reviewed ?? document.proposed;
  const readable = document.origin === "uploaded" && (READABLE_CATEGORIES.includes(document.category) || Boolean(found));
  const reviewable = readable && document.storage && !["uploading", "processing"].includes(document.status);
  const delivery = isManager && document.category === "supplier_invoice" && document.reviewed ? document.links.find((link) => link.type === "purchase") : undefined;
  const purchase = delivery ? ((await runQuery(ctx, getPurchase, { purchaseId: delivery.id })) as unknown as { id: string; number: number; reference: string | null; dueOn: string | null; status: string; total: Money; invoice: object | null }) : null;
  const shown = (amount: string) => money(parseAmount(amount, ctx.business.currency), ctx.business.currency).display;
  const src = `/api/documents/${document.id}/file`;
  return (
    <Page>
      <Watching on={(["queued", "processing"].includes(document.status) && !document.error) || (search.on && document.search.status === "processing")} />
      <Back href="/documents">Documents</Back>
      <PageHeader title={document.title} note={<>{document.categoryName}{document.reference && `, ${document.reference}`}{document.archived && ", archived"}</>}>
        {isManager && <OpenEntry variant="ghost" entry={{ kind: "confirm", command: "archive_documents", input: { documentIds: [document.id], archived: !document.archived }, title: document.archived ? "Bring it back?" : "Archive this document?", note: document.archived ? "It returns to your documents." : "It leaves the list and search. Nothing is deleted, and you can bring it back.", label: document.archived ? "Restore" : "Archive" }}>{document.archived ? "Restore" : "Archive"}</OpenEntry>}
        {isManager && isSheet(document.mimeType) && document.storage && <StartImport documentId={document.id} />}
        {document.storage && <a href={src} download className="press inline-flex h-11 items-center gap-2 rounded-control bg-brand px-4 font-semibold text-on-brand hover:bg-brand-hover"><Icon name="upload" className="size-[1.15em] rotate-180" />Download</a>}
      </PageHeader>
      {document.copies.length > 0 && (
        <div className="mb-4"><Notice>The same file is also here as {document.copies.map((copy, index) => <span key={copy.id}>{index > 0 && ", "}<Link href={`/documents/${copy.id}`} className="font-semibold underline">{copy.title}</Link></span>)}.</Notice></div>
      )}
      <div className="grid items-start gap-4 @4xl:grid-cols-[minmax(0,1fr)_24rem]">
        <Card flush title="Preview" action={<StatusChip status={document.status} waiting={Boolean(document.error)} />} className="overflow-hidden @4xl:sticky @4xl:top-[calc(var(--topbar)+1rem)]">
          {document.storage ? <Preview src={src} mimeType={document.mimeType} title={document.title} text={document.text} /> : <p className="px-4 pb-4 text-muted sm:px-5">The file was never stored. {document.error} Add it again.</p>}
        </Card>
        <div className="grid gap-4">
          {document.error && document.storage && (
            <Notice>{document.error}{document.status === "failed" && <span className="mt-2 block"><ReadAgain documentId={document.id} /></span>}</Notice>
          )}
          {purchase && purchase.status === "received" && document.reviewed && !purchase.invoice && (
            <Card title={`Bill for delivery ${purchase.number}`}>
              <p className="mb-3 text-muted">You checked this invoice. Record it against the delivery, so its number and due date are known. You see everything before it is saved.</p>
              <OpenEntry variant="primary" className="w-full" entry={{ kind: "supplier_invoice", purchase: { id: purchase.id, number: purchase.number, reference: purchase.reference, dueOn: purchase.dueOn, totalMinor: purchase.total.minor }, prefill: { reference: document.reviewed.invoiceNumber?.value, invoicedOn: document.reviewed.invoiceDate?.value, dueOn: document.reviewed.dueDate?.value, total: document.reviewed.total?.value } }}>Record this invoice</OpenEntry>
            </Card>
          )}
          {reviewable && !document.reviewed && (
            <Card title={found ? "Check what was read" : "What does it say?"} className="@container">
              {!found && <p className="mb-3 text-muted">Nothing could be read from it, so type in what matters.</p>}
              <ReviewForm key={document.proposed ? "read" : "blank"} documentId={document.id} found={found} checked={false} supplierSide={SUPPLIER_SIDE.includes(document.category)} />
            </Card>
          )}
          {document.reviewed && (
            <Card title="What it says" className="@container">
              <Facts rows={EXTRACTED_FIELDS.map((name) => { const value = document.reviewed![name]?.value; return value ? { label: FIELD_LABELS[name], value: name.endsWith("Date") ? fullDate(value) : ["subtotal", "tax", "total"].includes(name) ? shown(value) : value } : null; })} />
              {document.reviewed.items.length > 0 && (
                <ul className="mt-3 space-y-1 border-t border-line pt-3 text-sm">
                  {document.reviewed.items.map((item, index) => <li key={index} className="flex justify-between gap-3"><span className="min-w-0">{item.description}{item.quantity && <span className="text-muted"> × {item.quantity}</span>}</span><span className="shrink-0 tabular-nums">{item.total && shown(item.total)}</span></li>)}
                </ul>
              )}
              {reviewable && <details className="mt-3 border-t border-line pt-1"><summary className="flex min-h-11 cursor-pointer items-center font-semibold text-brand">Correct these details</summary><div className="pt-2"><ReviewForm key={document.history.length} documentId={document.id} found={document.reviewed} checked supplierSide={SUPPLIER_SIDE.includes(document.category)} /></div></details>}
            </Card>
          )}
          <Card title="Belongs to" action={document.storage ? <AttachRecord documentId={document.id} supplier={document.supplier} customer={document.customer} suggested={LIKELY[document.category] ?? "purchase"} /> : undefined}>
            {document.links.length === 0 ? <p className="text-muted">No record yet.</p> : (
              <ul className="divide-y divide-line">
                {document.links.map((link) => <li key={link.linkId} className="flex items-center justify-between gap-2"><Link href={link.href} className="min-w-0 truncate py-2 font-medium text-brand hover:underline">{link.label}</Link><Detach linkId={link.linkId} label={link.label} /></li>)}
              </ul>
            )}
          </Card>
          <Card title="Details" action={<EditDocument document={document} />}>
            <Facts
              rows={[
                document.supplier && { label: "Supplier", value: document.supplier.name, href: isManager ? `/suppliers/${document.supplier.id}` : undefined },
                document.customer && { label: "Customer", value: document.customer.name, href: `/customers/${document.customer.id}` },
                document.documentDate && { label: "Date on it", value: fullDate(document.documentDate) },
                document.reference && { label: "Number on it", value: document.reference },
                { label: "File name", value: document.fileName },
                { label: "Kind of file", value: `${fileLook(document.mimeType).name}, ${fileSize(document.sizeBytes)}` },
                { label: document.origin === "generated" ? "Made" : "Added", value: <><When at={document.uploadedAt} /><span className="block font-normal text-muted">{document.uploadedBy}</span></> },
                { label: "Fingerprint", value: <span className="font-normal text-muted">{document.sha256.slice(0, 16)}</span> },
                document.notes && { label: "Notes", value: <span className="font-normal whitespace-pre-line">{document.notes}</span> },
              ]}
            />
          </Card>
          {document.storage && (
            <Card title="Storage and search">
              <div className="space-y-4">
                <Facts
                  rows={[
                    { label: "Original kept in", value: storeName(document.storage) },
                    { label: "Search by meaning", value: search.on ? <SearchMark status={document.search.status} className="text-sm!" /> : "Off" },
                    search.on && document.search.status === "indexed" && document.search.at && { label: "Indexed", value: <><When at={document.search.at} /><span className="block font-normal text-muted">{document.search.parts === 1 ? "By its name and details" : `In ${document.search.parts} parts`}</span></> },
                  ]}
                />
                {search.on && document.search.error && <p className="text-sm text-pretty text-danger">{document.search.error}. Search by words still finds it.</p>}
                {search.on && document.search.status === "stale" && <p className="text-sm text-pretty text-muted">Its details changed after it was indexed.</p>}
                {!search.on && <p className="text-sm text-pretty text-muted">It is found by its name, its number and the words inside it.{isManager && <> <Link href="/settings/connections" className="font-semibold text-brand underline">Connections</Link></>}</p>}
                <div className="flex flex-wrap items-start gap-2">
                  <CheckOriginal documentId={document.id} />
                  {search.on && !document.archived && <IndexButton documentId={document.id} status={document.search.status} />}
                </div>
              </div>
            </Card>
          )}
          <Card title="History">
            <ol className="space-y-3">
              {document.history.map((event, index) => (
                <li key={index} className="flex gap-3">
                  <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${event.action.endsWith("failed") ? "bg-danger" : "bg-brand"}`} />
                  <span className="min-w-0"><span className="block font-medium">{DONE[event.action.replace("document.", "")] ?? event.action}</span><span className="block text-sm text-muted"><When at={event.at} />{event.by && `, ${event.by}`}</span>{typeof event.details.reason === "string" && <span className="block text-sm text-muted">{event.details.reason}</span>}</span>
                </li>
              ))}
            </ol>
          </Card>
        </div>
      </div>
    </Page>
  );
}
