"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { toast } from "sonner";
import type { Terms } from "@/agent/terms";
import { command } from "@/client/api";
import { useCopilot } from "@/components/copilot/provider";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/states";

/** The owner's own decision, made after reading what the provider does with the records. */
export function AiSwitch({ name, terms, on, blocked, isOwner, isDemo }: { name: string; terms: Terms; on: boolean; blocked: boolean; isOwner: boolean; isDemo: boolean }) {
  const router = useRouter();
  const { checkStatus } = useCopilot();
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const box = useId();
  async function set(next: boolean) {
    setBusy(true);
    try {
      await command("set_ai_answers", { on: next, ...(next && { agreedTo: terms.id }) }, crypto.randomUUID());
      toast.success(next ? "AI answers are on" : "AI answers are off");
      setAgreed(false);
      router.refresh();
      checkStatus();
    } catch (failure) {
      toast.error((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const asks = !on && !blocked && isOwner && !isDemo;
  return (
    <div className="space-y-3 text-pretty">
      <div className="flex items-start justify-between gap-4">
        <p>{on ? `${name} answers questions in the operations manager.` : "The operations manager answers from your records, without AI."}</p>
        <Chip tone={on ? "ok" : undefined} icon={on ? "check" : undefined}>{on ? "On" : "Off"}</Chip>
      </div>
      {isDemo && <p className="text-muted">Everything in the demo shop is invented, so AI may be used here without asking. Keep real names and figures out of it.</p>}
      {blocked && <p className="text-muted">{name}&rsquo;s free plan can&rsquo;t be used for a business in your country.</p>}
      {!isDemo && !blocked && (
        <ul className="list-disc space-y-1.5 pl-5 text-sm marker:text-muted">{terms.points.map((point) => <li key={point}>{point}</li>)}</ul>
      )}
      {asks && (
        <label htmlFor={box} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-control bg-sunken px-3.5 py-3 text-sm font-medium">
          <input id={box} type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} className="mt-0.5 size-5 shrink-0 accent-brand" />
          {terms.agree}
        </label>
      )}
      {isOwner && !blocked && (on ? <Button size="sm" busy={busy} onClick={() => set(false)}>Switch AI off</Button> : <Button size="sm" busy={busy} disabled={asks && !agreed} onClick={() => set(true)}>Switch AI on</Button>)}
      {!isOwner && <p className="text-sm text-muted">Only the owner can change this.</p>}
    </div>
  );
}
