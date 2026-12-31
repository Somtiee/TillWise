"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/icons";
import { Button, IconButton } from "@/components/ui/button";

type State = "idle" | "ready" | "off" | "not_set" | "available" | "restricted" | "not_offered" | "unreachable";
interface Status { state: State; connector: string; detail: string; setupUrl?: string; permission: "yes" | "off" | "not_set" }
export interface TranscriptResult { transcript: string; confidence: number; uncertain: string[]; durationSeconds: number }

function Waveform({ levels }: { levels: readonly number[] }) {
  const bars = 36;
  const filled = Array.from({ length: bars }, (_, index) => levels[Math.max(0, levels.length - bars + index)] ?? 0);
  return (
    <div aria-hidden className="flex h-10 w-full items-end gap-0.5">
      {filled.map((level, index) => (
        <span key={index} className="w-full min-w-[2px] rounded-sm bg-brand transition-[height] duration-100" style={{ height: `${Math.max(8, Math.min(100, Math.round(level * 100)))}%` }} />
      ))}
    </div>
  );
}
const fmt = (seconds: number) => `${Math.floor(seconds / 60)}:${(seconds % 60).toString().padStart(2, "0")}`;

export function VoiceRecorder({ onTranscript, onCancel, autoStart = false, max = 120 }: {
  onTranscript: (transcript: TranscriptResult) => void;
  onCancel: () => void;
  autoStart?: boolean;
  max?: number;
}) {
  const [phase, setPhase] = useState<"checking" | "ready" | "recording" | "processing" | "retry" | "unavailable">("checking");
  const [status, setStatus] = useState<Status | null>(null);
  const [levels, setLevels] = useState<number[]>([]);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [kept, setKept] = useState<Blob | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const bytes = useRef<Blob[]>([]);
  const audio = useRef<AudioContext | null>(null);
  const analyser = useRef<AnalyserNode | null>(null);
  const raf = useRef<number | null>(null);
  const tick = useRef<ReturnType<typeof setInterval> | null>(null);
  const started = useRef(false);

  useEffect(() => {
    let dropped = false;
    (async () => {
      try {
        const response = await fetch("/api/voice/transcribe", { method: "GET" });
        const body = await response.json();
        if (dropped) return;
        if (!response.ok) throw new Error(body?.error?.message ?? "Voice is not available");
        setStatus(body.data as Status);
        setPhase((body.data as Status).state === "ready" ? "ready" : "unavailable");
      } catch (failure) {
        if (!dropped) { setError((failure as Error).message); setPhase("unavailable"); }
      }
    })();
    return () => { dropped = true; stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { if (autoStart && phase === "ready" && !started.current) start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  function stop() {
    if (raf.current !== null) cancelAnimationFrame(raf.current);
    if (tick.current) clearInterval(tick.current);
    raf.current = null; tick.current = null;
    if (recorder.current?.state === "recording") recorder.current.stop();
    stream.current?.getTracks().forEach((track) => track.stop());
    audio.current?.close().catch(() => {});
    recorder.current = null; stream.current = null; audio.current = null; analyser.current = null;
  }
  useEffect(() => () => stop(), []);

  async function start() {
    setError(null); started.current = true;
    if (!window.isSecureContext) { setError("Microphones only work on HTTPS pages."); return; }
    if (!navigator.mediaDevices?.getUserMedia) { setError("This browser does not give web pages a microphone."); return; }
    let media: MediaStream;
    try {
      media = await navigator.mediaDevices.getUserMedia({ audio: { noiseSuppression: true, echoCancellation: true, autoGainControl: true } });
    } catch (failure) {
      const name = (failure as Error).name;
      setError(name === "NotAllowedError" ? "The browser did not let TILLWISE use the microphone. Allow it from the address bar." : name === "NotFoundError" ? "No microphone is plugged in or chosen." : name === "NotReadableError" ? "Another app is using the microphone. Close it and try again." : (failure as Error).message);
      return;
    }
    stream.current = media;
    const chosen = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((mime) => MediaRecorder.isTypeSupported(mime)) ?? "";
    // No timeslice: MediaRecorder gives one valid container on stop(). With 250ms chunks, some browsers' concatenated
    // bytes are a webm Deepgram refuses as "corrupt". The waveform reads the stream directly, not these chunks.
    const recorderObject = new MediaRecorder(media, { ...(chosen && { mimeType: chosen }), audioBitsPerSecond: 32_000 });
    recorder.current = recorderObject;
    bytes.current = [];
    recorderObject.addEventListener("dataavailable", (event) => { if (event.data.size) bytes.current.push(event.data); });
    recorderObject.start();
    setPhase("recording"); setSeconds(0); setLevels([]);
    tick.current = setInterval(() => setSeconds((current) => { const next = current + 1; if (next >= max) requestStop(); return next; }), 1000);
    audio.current = new (window.AudioContext || (window as typeof window & { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    const source = audio.current.createMediaStreamSource(media);
    const analyserNode = audio.current.createAnalyser();
    analyserNode.fftSize = 256;
    source.connect(analyserNode);
    analyser.current = analyserNode;
    const data = new Uint8Array(analyserNode.frequencyBinCount);
    const draw = () => {
      analyserNode.getByteTimeDomainData(data);
      let total = 0;
      for (const sample of data) total += Math.abs(sample - 128);
      // Speech is quiet beside the loudest sound a microphone can take, so it is lifted to where it can be seen.
      setLevels((current) => [...current.slice(-120), Math.min(1, Math.sqrt(total / data.length / 128) * 1.8)]);
      raf.current = requestAnimationFrame(draw);
    };
    draw();
  }
  function requestStop() {
    if (!recorder.current || recorder.current.state !== "recording") return;
    recorder.current.addEventListener("stop", async () => {
      if (tick.current) clearInterval(tick.current);
      if (raf.current !== null) cancelAnimationFrame(raf.current);
      const blob = new Blob(bytes.current, { type: recorder.current?.mimeType || "audio/webm" });
      stream.current?.getTracks().forEach((track) => track.stop());
      audio.current?.close().catch(() => {});
      await send(blob);
    }, { once: true });
    recorder.current.stop();
  }
  async function send(blob: Blob) {
    setKept(blob); setPhase("processing");
    try {
      const response = await fetch("/api/voice/transcribe", { method: "POST", headers: { "content-type": blob.type, "x-audio": "1" }, body: blob });
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error?.message ?? "Transcription failed");
      const result = body.data as TranscriptResult;
      if (!result.transcript) { setError("Nothing was heard. Try again a little closer to the microphone."); setPhase("retry"); return; }
      onTranscript(result);
    } catch (failure) {
      setError((failure as Error).message); setPhase("retry");
    }
  }
  function cancel() { stop(); started.current = false; onCancel(); }
  function again() { if (kept) return send(kept); start(); }

  if (phase === "checking") return <div className="rounded-control border border-line bg-sunken p-3 text-sm text-muted">Checking voice…</div>;
  if (phase === "unavailable") {
    return (
      <div role="alert" className="space-y-2 rounded-control border border-line bg-sunken p-3 text-sm">
        <p className="font-semibold">Voice can&rsquo;t record now.</p>
        <p className="text-muted">{status?.detail ?? error ?? "Voice is not available on this server."}</p>
        {status?.state === "off" && <p className="text-muted">The owner can switch it on in Settings.</p>}
        {status?.state === "not_set" && <p className="text-muted">The owner can read the terms and switch it on in Settings.</p>}
        <div className="flex flex-wrap gap-2 pt-1"><Button size="sm" variant="ghost" onClick={onCancel}>Close</Button></div>
      </div>
    );
  }
  return (
    <div className="space-y-3 rounded-control border border-line bg-sunken p-3">
      <div className="flex items-center gap-3">
        <span className={`flex size-10 shrink-0 items-center justify-center rounded-full ${phase === "recording" ? "animate-pulse bg-danger text-page" : "bg-brand text-on-brand"}`}>
          <Icon name={phase === "processing" ? "clock" : "mic"} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">{phase === "recording" ? `Recording… ${fmt(seconds)}` : phase === "processing" ? "Writing it down…" : phase === "retry" ? "Didn't quite catch that" : "Ready to record"}</p>
          <p className="text-xs text-muted">{phase === "recording" ? `Up to ${fmt(max)}. Press stop when done.` : phase === "processing" ? "Sending to Deepgram" : phase === "retry" ? (error ?? "Try again, or type what you meant") : "The browser will ask to use the mic."}</p>
        </div>
        {phase === "recording" && <IconButton name="stop" label="Stop recording" onClick={requestStop} className="bg-danger text-page hover:bg-danger hover:text-page" />}
      </div>
      {phase === "recording" && <Waveform levels={levels} />}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div className="flex flex-wrap gap-2">
        {phase === "ready" && <Button size="sm" variant="primary" icon="mic" onClick={start}>Start recording</Button>}
        {phase === "retry" && <Button size="sm" variant="primary" icon="retry" onClick={again}>Try again</Button>}
        {phase === "retry" && kept && <Button size="sm" onClick={() => send(kept)}>Send the same recording</Button>}
        <Button size="sm" variant="ghost" onClick={cancel}>{phase === "recording" ? "Cancel" : "Close"}</Button>
      </div>
    </div>
  );
}
