"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { fileSize } from "@/components/documents/look";
import { fullDate } from "@/components/charts/format";
import { useSubmit } from "@/components/entry/use-entry";
import { useUi } from "@/components/shell/ui-state";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/table";
import type { DocumentStatus, SearchStatus } from "@/documents/categories";
import { FileMark, SearchMark, StatusChip, When } from "./parts";

export interface VaultRow {
  id: string;
  title: string;
  categoryName: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  status: DocumentStatus;
  error: string | null;
  origin: "uploaded" | "generated";
  documentDate: string | null;
  reference: string | null;
  customer: { id: string; name: string } | null;
  supplier: { id: string; name: string } | null;
  uploadedBy: string | null;
  uploadedAt: string | Date;
  links: { linkId: string; label: string; href: string }[];
  search: { status: SearchStatus; error: string | null; at: string | Date | null; parts: number | null };
}

const MOVING = ["queued", "processing"];

/** Looks again while something is being read. Anything waiting on a missing reader has an explanation, and does not move. */
export function useRefreshWhile(busy: boolean) {
  const router = useRouter();
  useEffect(() => {
    if (!busy) return;
    let left = 20;
    const timer = setInterval(() => (left-- > 0 ? router.refresh() : clearInterval(timer)), 1500);
    return () => clearInterval(timer);
  }, [busy, router]);
}

/** `indexing` is whether this business's documents are indexed at all. Without it nothing is said about it here. */
export function VaultList({ rows, archived, indexing }: { rows: VaultRow[]; archived: boolean; indexing: boolean }) {
  const { session } = useUi();
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const { submit, busy, error } = useSubmit("archive_documents", () => setChosen(new Set()));
  useRefreshWhile(rows.some((row) => (MOVING.includes(row.status) && !row.error) || (indexing && !archived && row.search.status === "processing")));
  const here = rows.filter((row) => chosen.has(row.id));
  const toggle = (id: string) => setChosen((current) => { const next = new Set(current); if (!next.delete(id)) next.add(id); return next; });
  const Pick = ({ row }: { row: VaultRow }) => (
    <label className="-m-2 flex cursor-pointer p-2"><input type="checkbox" aria-label={`Choose ${row.title}`} checked={chosen.has(row.id)} onChange={() => toggle(row.id)} className="size-5 accent-(--brand)" /></label>
  );
  const Name = ({ row }: { row: VaultRow }) => (
    <span className="flex min-w-0 items-center gap-3">
      <FileMark mimeType={row.mimeType} />
      <span className="min-w-0">
        <Link href={`/documents/${row.id}`} className="block truncate font-medium hover:text-brand hover:underline">{row.title}</Link>
        <span className="block truncate text-sm text-muted">{[row.categoryName, row.reference, row.supplier?.name ?? row.customer?.name].filter(Boolean).join(", ")}</span>
      </span>
    </span>
  );
  return (
    <>
      <DataTable
        label="Documents"
        rows={rows}
        columns={[
          { header: "Choose", cell: (row) => <Pick row={row} /> },
          { header: "Document", grow: true, cell: (row) => <Name row={row} /> },
          { header: "Belongs to", cell: (row) => row.links.length ? <span className="flex flex-col whitespace-nowrap">{row.links.slice(0, 2).map((link) => <Link key={link.linkId} href={link.href} className="max-w-44 truncate text-brand hover:underline">{link.label}</Link>)}{row.links.length > 2 && <span className="text-sm text-muted">and {row.links.length - 2} more</span>}</span> : <span className="text-muted">Nothing yet</span> },
          { header: "Status", cell: (row) => <span className="flex flex-col items-start gap-1"><StatusChip status={row.status} waiting={Boolean(row.error)} />{indexing && row.status !== "failed" && <SearchMark status={row.search.status} />}</span> },
          { header: "Added", cell: (row) => <span className="whitespace-nowrap"><When at={row.uploadedAt}>{(text) => text.split(",").slice(0, 2).join(",") || "\u00a0"}</When><span className="block text-sm text-muted">{row.origin === "generated" ? "Made here" : fileSize(row.sizeBytes)}</span></span> },
        ]}
        mobile={(row) => (
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <Name row={row} />
              <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 pl-13 text-sm text-muted">
                <StatusChip status={row.status} waiting={Boolean(row.error)} />
                {indexing && row.status !== "failed" && <SearchMark status={row.search.status} />}
                {row.documentDate && <span>{fullDate(row.documentDate)}</span>}
                <span>{fileSize(row.sizeBytes)}</span>
              </div>
            </div>
            <Pick row={row} />
          </div>
        )}
      />
      <AnimatePresence>
        {here.length > 0 && (
          <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 24 }} transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }} className="sticky bottom-[calc(var(--tabbar)+0.5rem)] z-20 mx-2 mb-2 rounded-card border border-line bg-raised p-2 pl-4 shadow-pop md:bottom-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="mr-auto font-semibold tabular-nums">{here.length} chosen</span>
              <Button size="sm" variant="ghost" onClick={() => setChosen(new Set())}>Clear</Button>
              <a href={here.length === 1 ? `/api/documents/${here[0]!.id}/file` : `/api/documents/zip?ids=${here.map((row) => row.id).join(",")}`} download className="press inline-flex h-9 items-center rounded-control bg-brand px-3 text-sm font-semibold text-on-brand hover:bg-brand-hover pointer-coarse:h-11">{here.length === 1 ? "Download" : "Download ZIP"}</a>
              {session.isManager && <Button size="sm" busy={busy} onClick={() => submit({ documentIds: here.map((row) => row.id), archived: !archived })}>{archived ? "Restore" : "Archive"}</Button>}
            </div>
            {error && <p role="alert" className="mt-1 text-sm text-danger">{error}</p>}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
