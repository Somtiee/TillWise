"use client";

import { type ReactNode, useEffect, useState } from "react";
import { Icon, type IconName } from "@/components/icons";
import { SelectField } from "@/components/ui/field";
import { Chip } from "@/components/ui/states";
import { CATEGORIES, type DocumentStatus, SEARCH_LABELS, type SearchStatus, STATUS_LABELS } from "@/documents/categories";
import { fileLook } from "./look";

/** A small torn sheet with the kind of file on it. */
export function FileMark({ mimeType, large = false }: { mimeType: string; large?: boolean }) {
  const { icon, name } = fileLook(mimeType);
  return (
    <span aria-hidden className={`torn flex shrink-0 flex-col items-center justify-center gap-0.5 bg-brand-soft pb-1.5 text-brand ${large ? "h-16 w-13" : "h-12 w-10"}`}>
      <Icon name={icon} className={large ? "size-6" : "size-4.5"} />
      <span className="text-[0.625rem] leading-none font-bold">{name}</span>
    </span>
  );
}

const TONES: Record<DocumentStatus, { tone: "neutral" | "brand" | "ok" | "warn" | "danger"; icon?: IconName }> = {
  uploading: { tone: "neutral" },
  uploaded: { tone: "neutral" },
  queued: { tone: "neutral" },
  processing: { tone: "brand" },
  awaiting_review: { tone: "warn", icon: "alert" },
  approved: { tone: "ok", icon: "check" },
  linked: { tone: "ok", icon: "check" },
  failed: { tone: "danger", icon: "alert" },
};

/** Pictures and scans rest in the queue until something that can see them is connected, and say so. */
export function StatusChip({ status, waiting }: { status: DocumentStatus; waiting?: boolean }) {
  return <Chip {...TONES[status]}>{status === "queued" && waiting ? "Awaiting processing" : STATUS_LABELS[status]}</Chip>;
}

const SEARCH_TONES: Record<SearchStatus, "text-muted" | "text-brand" | "text-ok" | "text-warn" | "text-danger"> = { pending: "text-muted", processing: "text-brand", indexed: "text-ok", stale: "text-warn", failed: "text-danger" };

/** Whether a document can be found by its meaning. Quieter than its own status, which matters more. */
export function SearchMark({ status, className = "" }: { status: SearchStatus; className?: string }) {
  return <span className={`inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap ${SEARCH_TONES[status]} ${className}`}><Icon name={status === "failed" || status === "stale" ? "alert" : "search"} className={`size-3.5 ${status === "processing" ? "animate-pulse" : ""}`} />{SEARCH_LABELS[status]}</span>;
}

export function CategorySelect({ value, onValue, custom, label = "Category", isManager = true, className }: { value: string; onValue: (value: string) => void; custom: readonly { id: string; name: string }[]; label?: string; isManager?: boolean; className?: string }) {
  return (
    <SelectField label={label} value={value} onChange={(event) => onValue(event.target.value)} wrap={className}>
      {CATEGORIES.filter((category) => isManager || "staff" in category || category.key === value || category.key === "expense_receipt" || category.key === "general").map((category) => <option key={category.key} value={category.key}>{category.one}</option>)}
      {custom.length > 0 && <optgroup label="Your own">{custom.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</optgroup>}
    </SelectField>
  );
}

/** Times are written on the server's clock during rendering, so they are filled in once the page is in the browser. */
export function When({ at, children }: { at: string | Date; children?: (text: string) => ReactNode }) {
  const [text, setText] = useState("");
  useEffect(() => setText(new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(at))), [at]);
  return <>{children ? children(text) : text || "\u00a0"}</>;
}
