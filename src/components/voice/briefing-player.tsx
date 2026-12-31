"use client";
import { useEffect, useRef, useState } from "react";
import { IconButton } from "@/components/ui/button";

export function BriefingPlayer({ canPlay }: { canPlay: boolean }) {
  const ref = useRef<HTMLAudioElement | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "playing" | "error">("idle");
  const [reason, setReason] = useState<string | null>(null);
  useEffect(() => {
    const audio = ref.current;
    if (!audio) return;
    const onPlay = () => setState("playing");
    const onEnd = () => setState("idle");
    audio.addEventListener("play", onPlay); audio.addEventListener("ended", onEnd); audio.addEventListener("pause", onEnd);
    return () => { audio.removeEventListener("play", onPlay); audio.removeEventListener("ended", onEnd); audio.removeEventListener("pause", onEnd); };
  }, []);
  async function play() {
    const audio = ref.current;
    if (!audio) return;
    if (state === "playing") { audio.pause(); return; }
    setState("loading"); setReason(null);
    try {
      const check = await fetch("/api/voice/briefing", { method: "GET" });
      if (!check.ok) { const body = await check.json().catch(() => null); throw new Error(body?.error?.message ?? "The briefing can't be read aloud"); }
      audio.src = `/api/voice/briefing?${Date.now()}`;
      await audio.play();
    } catch (error) {
      setState("error"); setReason((error as Error).message);
    }
  }
  if (!canPlay) return null;
  return (
    <div className="flex items-center gap-2 text-sm">
      <IconButton name={state === "playing" ? "pause" : "play"} label={state === "playing" ? "Pause briefing" : "Read the briefing aloud"} onClick={play} className="text-brand" />
      <span className="text-muted">{state === "loading" ? "Fetching…" : state === "error" ? reason ?? "Something went wrong" : state === "playing" ? "Reading aloud" : "Read aloud"}</span>
      <audio ref={ref} preload="none" />
    </div>
  );
}
