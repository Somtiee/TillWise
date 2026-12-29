"use client";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { useId, useState } from "react";
import { toast } from "sonner";
import { command, post } from "@/client/api";
import { Button } from "@/components/ui/button";

/** Runs one piece of work, shows what came of it, and brings the page up to date. */
function useWork() {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  async function run<T>(name: string, work: () => Promise<T>, done?: (result: T) => void) {
    setBusy(name);
    try {
      // Not `done?.(await work())`, which skips the work itself when nothing follows it.
      const result = await work();
      done?.(result);
    } catch (failure) {
      toast.error((failure as Error).message);
    } finally {
      setBusy(null);
      router.refresh();
    }
  }
  return { busy, run };
}

type Checked = { found: number; expected: number; missing: { id: string; title: string }[] };
const files = (count: number) => `${count} file${count === 1 ? "" : "s"}`;

export function BoxTools({ elsewhere, canMove }: { elsewhere: number; canMove: boolean }) {
  const { busy, run } = useWork();
  const [checked, setChecked] = useState<Checked | null>(null);
  const [moved, setMoved] = useState<{ total: number; problems: string[] } | null>(null);
  async function move() {
    let total = 0;
    for (;;) {
      const step = await post<{ moved: number; left: number; problems: string[] }>("/api/connections/box", { action: "move" });
      total += step.moved;
      setMoved({ total, problems: step.problems });
      if (!step.moved || !step.left || step.problems.length) return;
    }
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" busy={busy === "check"} disabled={busy !== null} onClick={() => run("check", () => post<Checked>("/api/connections/box", { action: "check" }), setChecked)}>Check Box now</Button>
        {canMove && elsewhere > 0 && <Button size="sm" busy={busy === "move"} disabled={busy !== null} onClick={() => run("move", move)}>Copy {files(elsewhere)} into Box</Button>}
      </div>
      <div aria-live="polite" className="space-y-2 text-sm text-pretty">
        {checked && (checked.missing.length === 0
          ? <p className="text-ok">Box answered, and this business&rsquo;s folders are in place. {checked.expected ? `${checked.found} of ${checked.expected} documents are there.` : "No documents are kept there yet."}</p>
          : <div className="text-danger"><p>{checked.expected - checked.found} of {checked.expected} documents are not in their Box folder any more. They may have been moved or deleted in Box.</p><ul className="mt-1 list-disc pl-5">{checked.missing.map((row) => <li key={row.id}><Link href={`/documents/${row.id}`} className="underline">{row.title}</Link></li>)}</ul></div>)}
        {moved && <p>{files(moved.total)} copied into Box and checked. The earlier copies stay on the server.</p>}
        {moved?.problems.map((problem) => <p key={problem} className="text-danger">{problem}.</p>)}
      </div>
    </div>
  );
}

export function IndexWaiting({ waiting }: { waiting: number }) {
  const { busy, run } = useWork();
  return <Button size="sm" busy={busy !== null} onClick={() => run("index", () => command("index_waiting_documents", {}, crypto.randomUUID()), () => toast.success("Indexing has started"))}>Index {waiting} waiting</Button>;
}

export function SearchSwitch({ on, terms, isDemo, leftovers }: { on: boolean; terms: { id: string; points: readonly string[]; agree: string }; isDemo: boolean; leftovers: number }) {
  const { busy, run } = useWork();
  const [agreed, setAgreed] = useState(false);
  const box = useId();
  const set = (next: boolean) => run("set", () => command("set_document_search", { on: next, ...(next && { agreedTo: terms.id }) }, crypto.randomUUID()), () => { setAgreed(false); toast.success(next ? "Search by meaning is on" : "Search by meaning is off"); });
  return (
    <div className="space-y-3 text-pretty">
      {isDemo ? <p className="text-sm text-muted">Everything in the demo shop is invented, so its documents may be indexed without asking.</p>
        : <ul className="list-disc space-y-1.5 pl-5 text-sm marker:text-muted">{terms.points.map((point) => <li key={point}>{point}</li>)}</ul>}
      {!on && !isDemo && (
        <label htmlFor={box} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-control bg-sunken px-3.5 py-3 text-sm font-medium">
          <input id={box} type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} className="mt-0.5 size-5 shrink-0 accent-brand" />
          {terms.agree}
        </label>
      )}
      {on ? <Button size="sm" busy={busy !== null} onClick={() => set(false)}>Switch it off for this business</Button>
        : <Button size="sm" busy={busy !== null} disabled={!isDemo && !agreed} onClick={() => set(true)}>Switch it on for this business</Button>}
      {!on && leftovers > 0 && <div className="space-y-2 text-sm"><p className="text-danger">Pinecone still holds {leftovers} document{leftovers === 1 ? "" : "s"}, because deleting did not finish.</p><Button size="sm" busy={busy !== null} onClick={() => set(false)}>Delete them again</Button></div>}
    </div>
  );
}
