"use client";

import { useEffect, useState } from "react";
import { query } from "@/client/api";
import { Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Empty, Skeleton } from "@/components/ui/states";
import { useCopilot } from "./provider";

interface Saved { id: string; title: string; at: string }

const when = (at: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(at));

/** Your own earlier conversations. Nobody else in the business can open them. */
export function History() {
  const { open, setHistory } = useCopilot();
  const [rows, setRows] = useState<Saved[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);

  useEffect(() => {
    query<Saved[]>("list_conversations", { limit: 50 }).then(setRows, (problem: Error) => setError(problem.message));
  }, []);

  async function choose(id: string) {
    setOpening(id);
    setError(null);
    try {
      await open(id);
    } catch (problem) {
      setError((problem as Error).message);
      setOpening(null);
    }
  }

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="display text-xl">Earlier conversations</h2>
        <Button variant="ghost" size="sm" onClick={() => setHistory(false)}>Back</Button>
      </div>
      {error && <p role="alert" className="mb-3 rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
      {!rows && !error && <div className="space-y-2"><Skeleton className="h-14" /><Skeleton className="h-14" /><Skeleton className="h-14" /></div>}
      {rows?.length === 0 && <Empty icon="receipt" title="No conversations yet">Everything you ask is kept here, for you only.</Empty>}
      {rows && rows.length > 0 && (
        <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
          {rows.map((row) => (
            <li key={row.id}>
              <button type="button" disabled={opening !== null} aria-busy={opening === row.id} onClick={() => choose(row.id)} className="flex min-h-14 w-full items-center gap-3 px-3.5 py-2 text-left hover:bg-sunken disabled:opacity-60">
                <span className="min-w-0 flex-1"><span className="block truncate font-medium">{row.title}</span><span className="block text-sm text-muted">{when(row.at)}</span></span>
                <Icon name="right" className="size-4 shrink-0 text-muted" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
