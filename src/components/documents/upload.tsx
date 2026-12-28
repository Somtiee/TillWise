"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ChangeEvent, type DragEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { ACCEPT, uploadFile } from "@/client/files";
import { fileSize } from "@/components/documents/look";
import type { EntryProps } from "@/components/entry/parts";
import { useQuery } from "@/components/entry/use-entry";
import { Icon } from "@/components/icons";
import { type Entry, useUi } from "@/components/shell/ui-state";
import { Button, IconButton } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { CategorySelect } from "./parts";

const MAX_FILES = 20;
const AT_ONCE = 3;

interface Item {
  id: string;
  /** Sent with the file, so a repeated request stores it once. */
  key: string;
  file: File;
  state: "waiting" | "sending" | "done" | "duplicate" | "failed";
  part: number;
  documentId?: string;
  copyOf?: { id: string; title: string };
  error?: string;
}

/** Several files at a time, each on its own, so one that is refused never holds up the rest. */
export function UploadForm({ open, close, entry }: EntryProps & { entry: Extract<Entry, { kind: "upload" }> }) {
  const router = useRouter();
  const { session } = useUi();
  const { data: overview } = useQuery<{ custom: { id: string; name: string }[]; maxUploadBytes: number }>(open ? "document_overview" : null);
  const [category, setCategory] = useState(entry.category ?? "general");
  const [items, setItems] = useState<Item[]>([]);
  const [started, setStarted] = useState(false);
  const running = useRef(new Map<string, () => void>());
  // The sheet stays mounted when it closes, so the next time it opens it starts afresh.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setItems([]);
      setStarted(false);
    }
  }
  const limit = overview?.maxUploadBytes ?? 20 * 1024 * 1024;

  const change = (id: string, next: Partial<Item>) => setItems((current) => current.map((item) => (item.id === id ? { ...item, ...next } : item)));
  function add(files: Iterable<File>) {
    const next = [...files].map((file): Item => {
      const error = file.size === 0 ? "This file is empty" : file.size > limit ? `Bigger than ${fileSize(limit)}` : undefined;
      return { id: crypto.randomUUID(), key: crypto.randomUUID(), file, state: error ? "failed" : "waiting", part: 0, error };
    });
    setItems((current) => [...current, ...next].slice(0, MAX_FILES));
    if (!busy) setStarted(false);
  }
  const given = useRef(false);
  useEffect(() => {
    if (!given.current && entry.files?.length) add(entry.files);
    given.current = true;
  });

  async function send(item: Item, allowDuplicate = false) {
    change(item.id, { state: "sending", part: 0, error: undefined });
    const link = entry.link && { type: entry.link.type, id: entry.link.id };
    const { done, cancel } = uploadFile(item.file, { category, supplierId: entry.supplierId, customerId: entry.customerId, link, allowDuplicate }, item.key, (part) => change(item.id, { part }));
    running.current.set(item.id, cancel);
    try {
      const result = await done;
      if (result.status === "stored") change(item.id, { state: "done", part: 1, documentId: result.documentId });
      else change(item.id, { state: "duplicate", copyOf: result.existing });
    } catch (failure) {
      // A new key, because what the last one started may already be marked as failed.
      change(item.id, { key: crypto.randomUUID(), state: "failed", error: (failure as Error).message });
    } finally {
      running.current.delete(item.id);
      router.refresh();
    }
  }
  const sending = items.filter((item) => item.state === "sending").length;
  const waiting = items.filter((item) => item.state === "waiting");
  useEffect(() => {
    if (started) for (const item of waiting.slice(0, AT_ONCE - sending)) void send(item);
  });

  const done = items.filter((item) => item.state === "done");
  const busy = sending > 0 || (started && waiting.length > 0);
  const finished = started && !busy && items.length > 0;
  const only = done.length === 1 && items.length === 1 ? done[0]!.documentId : null;
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (next) return;
        for (const cancel of running.current.values()) cancel();
        close();
      }}
      title="Add documents"
      description={entry.link ? `They will be attached to ${entry.link.label}.` : undefined}
      footer={
        finished && !waiting.length ? (
          <div className="flex gap-2">
            <Button size="lg" className="min-w-0 flex-1" onClick={() => { setItems([]); setStarted(false); }}>Add more</Button>
            <Button size="lg" variant="primary" className="min-w-0 flex-1" onClick={() => { close(); if (only && !entry.link) router.push(`/documents/${only}`); }}>{only && !entry.link ? "Open it" : "Done"}</Button>
          </div>
        ) : (
          <Button size="lg" variant="primary" className="w-full" busy={busy} disabled={!waiting.length} onClick={() => setStarted(true)}>
            {busy ? `Uploading ${done.length + 1} of ${items.length}` : waiting.length > 1 ? `Upload ${waiting.length} files` : "Upload"}
          </Button>
        )
      }
    >
      <div className="space-y-4">
        <DropZone onFiles={add} compact={items.length > 0}>
          <span className="block font-semibold">{items.length ? "Add more files" : "Choose files, or drop them here"}</span>
          <span className="mt-0.5 block text-sm text-muted">PDF, Word, Excel, CSV, text, JPG, PNG or WebP. Up to {fileSize(limit)} each.</span>
        </DropZone>
        {items.length > 0 && !started && <CategorySelect label={items.length > 1 ? "What are they?" : "What is it?"} value={category} onValue={setCategory} custom={overview?.custom ?? []} isManager={session.isManager} />}
        <ul aria-label="Chosen files" aria-live="polite" className="space-y-2">
          <AnimatePresence initial={false}>
            {items.map((item) => (
              <motion.li key={item.id} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.98 }} transition={{ duration: 0.2 }} className="rounded-control border border-line px-3 py-2.5">
                <div className="flex items-center gap-3">
                  <Icon name={item.state === "done" ? "check" : item.state === "failed" || item.state === "duplicate" ? "alert" : "documents"} className={`size-5 ${item.state === "done" ? "text-ok" : item.state === "failed" ? "text-danger" : item.state === "duplicate" ? "text-warn" : "text-muted"}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{item.file.name}</span>
                    <span className={`block text-sm ${item.state === "failed" ? "text-danger" : "text-muted"}`}>
                      {item.state === "failed" ? item.error
                        : item.state === "duplicate" ? <>Already here as <Link href={`/documents/${item.copyOf!.id}`} onClick={close} className="font-medium text-brand underline">{item.copyOf!.title}</Link></>
                        : item.state === "sending" ? (item.part < 1 ? `${Math.round(item.part * 100)}%` : "Checking and storing")
                        : item.state === "done" ? "Stored" : fileSize(item.file.size)}
                    </span>
                  </span>
                  {item.state === "duplicate" && <Button size="sm" onClick={() => send(item, true)}>Keep both</Button>}
                  {item.state === "failed" && item.file.size > 0 && item.file.size <= limit && <Button size="sm" onClick={() => send(item)}>Try again</Button>}
                  {item.state !== "done" && item.state !== "sending" && <IconButton name="close" label={`Remove ${item.file.name}`} className="-mr-2" onClick={() => setItems((current) => current.filter((other) => other.id !== item.id))} />}
                </div>
                {item.state === "sending" && (
                  <div role="progressbar" aria-label={`Uploading ${item.file.name}`} aria-valuenow={Math.round(item.part * 100)} aria-valuemin={0} aria-valuemax={100} className="mt-2 h-1.5 overflow-hidden rounded-full bg-sunken">
                    <span className={`block h-full origin-left rounded-full bg-brand transition-transform duration-200 ${item.part >= 1 ? "animate-pulse" : ""}`} style={{ transform: `scaleX(${Math.max(0.03, item.part)})` }} />
                  </div>
                )}
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      </div>
    </Sheet>
  );
}

/** A file button that is also a place to drop files. On a phone it opens the camera, photos and files. */
export function DropZone({ onFiles, accept = ACCEPT, multiple = true, compact = false, busy = false, children }: { onFiles: (files: File[]) => void; accept?: string; multiple?: boolean; compact?: boolean; busy?: boolean; children: ReactNode }) {
  const [over, setOver] = useState(false);
  const drag = (inside: boolean) => (event: DragEvent) => {
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    setOver(inside);
  };
  return (
    <label
      onDragOver={drag(true)}
      onDragLeave={drag(false)}
      onDrop={(event) => {
        drag(false)(event);
        const files = [...event.dataTransfer.files];
        if (files.length && !busy) onFiles(multiple ? files : files.slice(0, 1));
      }}
      className={`press flex cursor-pointer items-center gap-4 rounded-card border-2 border-dashed px-4 transition-colors focus-within:border-brand focus-within:bg-brand-soft ${compact ? "py-3" : "flex-col py-8 text-center"} ${over ? "border-brand bg-brand-soft" : "border-line-strong/60 hover:border-brand"}`}
    >
      <input
        type="file"
        multiple={multiple}
        accept={accept}
        disabled={busy}
        className="sr-only"
        onChange={(event: ChangeEvent<HTMLInputElement>) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          if (files.length) onFiles(files);
        }}
      />
      <span className={`flex shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand transition-transform duration-300 ${over ? "-translate-y-1" : ""} ${compact ? "size-10" : "size-14"}`}><Icon name="upload" className={compact ? "size-5" : "size-7"} /></span>
      <span className="min-w-0">{children}</span>
    </label>
  );
}

/** Files dropped anywhere on the page open the upload sheet with them already in it. */
export function DropAnywhere({ children }: { children: ReactNode }) {
  const { openEntry, entry } = useUi();
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  const files = (event: DragEvent) => event.dataTransfer.types.includes("Files") && !entry;
  return (
    <div
      onDragEnter={(event) => { if (files(event)) { depth.current++; setOver(true); } }}
      onDragLeave={(event) => { if (files(event) && --depth.current <= 0) { depth.current = 0; setOver(false); } }}
      onDragOver={(event) => files(event) && event.preventDefault()}
      onDrop={(event) => {
        if (!files(event)) return;
        event.preventDefault();
        depth.current = 0;
        setOver(false);
        openEntry({ kind: "upload", files: [...event.dataTransfer.files] });
      }}
      className="relative"
    >
      {children}
      {over && (
        <div className="pointer-events-none absolute -inset-2 z-40 flex animate-[fade_150ms] items-start justify-center rounded-card border-2 border-dashed border-brand bg-brand-soft/90 pt-32">
          <p className="flex items-center gap-3 rounded-card bg-raised px-5 py-4 font-semibold shadow-pop"><Icon name="upload" className="text-brand" />Drop to add to your documents</p>
        </div>
      )}
    </div>
  );
}
