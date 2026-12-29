"use client";

import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { Icon } from "@/components/icons";
import { useUi } from "@/components/shell/ui-state";
import { Chip } from "@/components/ui/states";
import { useCopilot } from "./provider";

/** Says who is answering, from what the server found out. It never names a model as answering unless the server says so. */
export function StatusBar() {
  const { status, checkStatus } = useCopilot();
  const { session } = useUi();
  const [open, setOpen] = useState(false);
  const details = useId();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => void checkStatus(), []);

  if (!status) return <p className="min-h-10 border-b border-line px-4 py-2 text-sm text-muted sm:px-5">Checking who is answering</p>;
  const working = status.live && status.state === "connected";
  return (
    <div className="border-b border-line bg-surface text-sm">
      <button type="button" aria-expanded={open} aria-controls={details} onClick={() => setOpen(!open)} className="flex min-h-10 w-full items-center gap-2 px-4 py-1.5 text-left hover:bg-sunken sm:px-5 pointer-coarse:min-h-11">
        {working ? <Chip tone="ok" icon="check">{status.name} connected</Chip> : status.live ? <Chip tone="warn" icon="alert">{status.name}: {status.label.toLowerCase()}</Chip> : <Chip tone="warn">Test mode</Chip>}
        <span className="min-w-0 flex-1 truncate text-muted">{working ? "Answers are written by AI from your records" : status.live ? "You can still get answers without AI" : "From your records, without AI"}</span>
        <Icon name="down" className={`size-4 shrink-0 text-muted transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div id={details} className="space-y-2 px-4 pt-1 pb-3 sm:px-5">
          <p><strong className="font-semibold">{status.name}: {status.label.toLowerCase()}.</strong> {status.detail}</p>
          {!status.live && <p className="text-muted">Until a model is switched on, TILLWISE matches your question to a set of built-in answers. The figures and drafts are real, but it understands fewer ways of asking and can&rsquo;t write a summary of its own.</p>}
          {session.isOwner && <Link href="/settings#connections" className="inline-flex min-h-9 items-center gap-1 font-semibold text-brand hover:underline pointer-coarse:min-h-11">See connections<Icon name="right" className="size-4" /></Link>}
        </div>
      )}
    </div>
  );
}
