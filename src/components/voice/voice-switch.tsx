"use client";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { toast } from "sonner";
import { command } from "@/client/api";
import { VOICE_TERMS } from "@/agent/voice-terms";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/states";

export function VoiceSwitch({ on, isOwner, isDemo }: { on: boolean; isOwner: boolean; isDemo: boolean }) {
  const router = useRouter();
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const box = useId();
  async function set(next: boolean) {
    setBusy(true);
    try {
      await command("set_voice", { on: next, ...(next && { agreedTo: VOICE_TERMS.id }) }, crypto.randomUUID());
      toast.success(next ? "Voice is on for this business" : "Voice is off for this business");
      setAgreed(false); router.refresh();
    } catch (failure) { toast.error((failure as Error).message); }
    finally { setBusy(false); }
  }
  const asks = !on && isOwner && !isDemo;
  return (
    <div className="space-y-3 text-pretty">
      <div className="flex items-start justify-between gap-4">
        <p>{on ? "TILLWISE can send recordings and briefing text to Deepgram." : "Typing-only. TILLWISE sends no recording or briefing text anywhere."}</p>
        <Chip tone={on ? "ok" : undefined} icon={on ? "check" : undefined}>{on ? "On" : "Off"}</Chip>
      </div>
      {isDemo && <p className="text-muted">Everything in the demo shop is invented, so voice may be used here without asking. Keep real names and figures out of it.</p>}
      {!isDemo && <ul className="list-disc space-y-1.5 pl-5 text-sm marker:text-muted">{VOICE_TERMS.points.map((point) => <li key={point}>{point}</li>)}</ul>}
      {asks && (
        <label htmlFor={box} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-control bg-sunken px-3.5 py-3 text-sm font-medium">
          <input id={box} type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} className="mt-0.5 size-5 shrink-0 accent-brand" />
          {VOICE_TERMS.agree}
        </label>
      )}
      {isOwner && (on
        ? <Button size="sm" busy={busy} onClick={() => set(false)}>Switch voice off</Button>
        : <Button size="sm" busy={busy} disabled={asks && !agreed} onClick={() => set(true)}>Switch voice on</Button>)}
      {!isOwner && <p className="text-sm text-muted">Only the owner can change this.</p>}
    </div>
  );
}
