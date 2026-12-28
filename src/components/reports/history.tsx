"use client";

import Link from "next/link";
import { useState } from "react";
import { When } from "@/components/documents/parts";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/states";
import { fullDate } from "@/components/charts/format";

export interface MadeReport { id: string; kind: string; title: string; reference: string; revision: number; latest: boolean; from: string | null; to: string | null; subject: string | null; documentId: string | null; madeAt: string | Date; by: string | null }

const LINK = "press inline-flex h-9 items-center rounded-control border border-line bg-raised px-3 text-sm font-semibold hover:border-line-strong pointer-coarse:h-11";

export function ReportHistory({ rows }: { rows: MadeReport[] }) {
  const [chosen, setChosen] = useState<string[]>([]);
  const [excel, setExcel] = useState(false);
  const here = rows.filter((row) => chosen.includes(row.id));
  return (
    <>
      <ul className="divide-y divide-line">
        {rows.map((row, index) => (
          <li key={row.id} style={{ "--i": Math.min(index, 12) * 0.6 } as React.CSSProperties} className="rise flex items-center gap-3 px-4 py-3 sm:px-5">
            <label className="-m-2 flex cursor-pointer p-2"><input type="checkbox" aria-label={`Choose ${row.title} ${row.reference}`} checked={chosen.includes(row.id)} onChange={() => setChosen(chosen.includes(row.id) ? chosen.filter((id) => id !== row.id) : [...chosen, row.id])} className="size-5 accent-(--brand)" /></label>
            <Link href={`/reports/${row.id}`} className="group min-w-0 flex-1">
              <span className="block truncate font-medium group-hover:text-brand group-hover:underline">{row.title}{row.subject && ` for ${row.subject}`}</span>
              <span className="block truncate text-sm text-muted">{row.reference}{row.revision > 1 && `, revision ${row.revision}`}{row.from && row.to && `, ${row.from === row.to ? fullDate(row.from) : `${fullDate(row.from)} to ${fullDate(row.to)}`}`}</span>
              <span className="block truncate text-sm text-muted"><When at={row.madeAt} />{row.by && `, ${row.by}`}</span>
            </Link>
            {!row.latest && <Chip>Replaced</Chip>}
            <span className="hidden gap-1.5 @2xl:flex">{(["pdf", "xlsx", "csv"] as const).map((format) => <a key={format} href={`/api/reports/${row.id}/${format}`} download aria-label={`Download ${row.title} ${row.reference} as ${format}`} className={LINK}>{{ pdf: "PDF", xlsx: "Excel", csv: "CSV" }[format]}</a>)}</span>
            <a href={`/api/reports/${row.id}/pdf`} download aria-label={`Download ${row.title} ${row.reference} as PDF`} className="press flex size-11 items-center justify-center rounded-control text-brand hover:bg-sunken @2xl:hidden"><Icon name="upload" className="size-5 rotate-180" /></a>
          </li>
        ))}
      </ul>
      {here.length > 0 && (
        <div className="sticky bottom-[calc(var(--tabbar)+0.5rem)] z-20 mx-2 mb-2 flex animate-[rise_250ms_var(--curve-out)] flex-wrap items-center gap-2 rounded-card border border-line bg-raised p-2 pl-4 shadow-pop md:bottom-3">
          <span className="mr-auto font-semibold tabular-nums">{here.length} chosen</span>
          <label className="flex min-h-9 cursor-pointer items-center gap-2 px-1 text-sm"><input type="checkbox" checked={excel} onChange={(event) => setExcel(event.target.checked)} className="size-4.5 accent-(--brand)" />Excel as well</label>
          <Button size="sm" variant="ghost" onClick={() => setChosen([])}>Clear</Button>
          <a href={`/api/reports/zip?ids=${here.map((row) => row.id).join(",")}&formats=${excel ? "pdf,xlsx" : "pdf"}`} download className="press inline-flex h-9 items-center rounded-control bg-brand px-3 text-sm font-semibold text-on-brand hover:bg-brand-hover pointer-coarse:h-11">Download ZIP</a>
        </div>
      )}
    </>
  );
}
