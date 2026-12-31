"use client";

import { motion } from "motion/react";
import Link from "next/link";
import { type FormEvent, Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import { ApprovalSlips } from "@/components/approval-slips";
import { Mark } from "@/components/brand";
import { Icon } from "@/components/icons";
import { useUi } from "@/components/shell/ui-state";
import { Button, IconButton } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { Chip, Skeleton } from "@/components/ui/states";
import { VoiceRecorder } from "@/components/voice/recorder";
import { Evidence } from "./evidence";
import { History } from "./history";
import { type Reply, useCopilot } from "./provider";
import { StatusBar } from "./status";
import { stepLabel, topicsFor } from "./words";

const BULLET = /^\s*[-*•]\s+/;
/** The copilot writes plain sentences, short lists and the odd bold word. Everything is rendered as text, never as HTML. */
function Prose({ text }: { text: string }) {
  const inline = (line: string): ReactNode =>
    line.replace(/`/g, "").split(/\*\*(.+?)\*\*/g).map((part, index) => (index % 2 ? <strong key={index}>{part}</strong> : <Fragment key={index}>{part}</Fragment>));
  // Runs of list lines and runs of other lines, whether or not there is an empty line between them.
  const runs: { list: boolean; lines: string[] }[] = [];
  for (const line of text.trim().split("\n")) {
    const list = BULLET.test(line);
    const last = runs.at(-1);
    if (!line.trim()) runs.push({ list: false, lines: [] });
    else if (last?.list === list) last.lines.push(line);
    else runs.push({ list, lines: [line] });
  }
  return runs.filter((run) => run.lines.length).map(({ list, lines }, index) => {
    if (!list) return <p key={index} className="whitespace-pre-line">{inline(lines.map((line) => line.replace(/^#{1,4}\s+(.*)$/, "**$1**")).join("\n"))}</p>;
    return (
      <ul key={index} className="list-disc space-y-1 pl-5 marker:text-muted">
        {lines.map((line, at) => <li key={at} className={/^\s{2,}/.test(line) ? "ml-5" : undefined}>{inline(line.replace(BULLET, ""))}</li>)}
      </ul>
    );
  });
}

/** Tells apart an answer a model wrote, one worked out from the records, and a fixed reply. */
function Source({ reply }: { reply: Reply }) {
  if (reply.engine === "model") return <Chip tone="brand">Written by {reply.model ?? "AI"}, from your records</Chip>;
  if (reply.engine === "records") return <Chip icon="check">From your records. No AI used</Chip>;
  return <Chip tone="warn">Test mode reply. No AI used</Chip>;
}

function Cards({ reply, business }: { reply: Reply; business: string }) {
  const cards = reply.cards.map((card, index) => <Evidence key={index} card={card} business={business} />);
  if (!cards.length) return null;
  // A model explains in its own words, so its evidence is there to check. Without one, the evidence is the answer.
  if (reply.engine !== "model") return <div className="space-y-3">{cards}</div>;
  return (
    <details className="group">
      <summary className="flex min-h-9 w-fit cursor-pointer list-none items-center gap-1 rounded-control text-sm font-semibold text-brand hover:underline pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
        <Icon name="right" className="size-4 transition-transform group-open:rotate-90" />
        What this is based on ({cards.length})
      </summary>
      <div className="mt-1 space-y-3">{cards}</div>
    </details>
  );
}

function Answer({ reply, live, last }: { reply: Reply; live: boolean; last: boolean }) {
  const { session } = useUi();
  const { settle, send, retry, status } = useCopilot();
  const waiting = live && !reply.text && !reply.error;
  const failed = (reply.error || reply.stopped) && last && !live;
  return (
    <div className="flex gap-3">
      <Mark busy={live} className="mt-0.5 size-6 shrink-0 text-brand" />
      <div className="min-w-0 flex-1 space-y-3" aria-busy={live}>
        {reply.steps.length > 0 && (
          <ul aria-label="Records checked" className="flex flex-wrap gap-1.5">
            {reply.steps.map((step) => (
              <motion.li key={step.id} initial={live ? { opacity: 0, x: -8 } : false} animate={{ opacity: 1, x: 0 }} className={`flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium ${step.state === "failed" ? "bg-warn-soft text-warn" : "bg-sunken text-muted"}`}>
                {step.state === "running" ? <Mark busy className="size-3.5" /> : <Icon name={step.state === "done" ? "check" : "alert"} className="size-3.5" />}
                {stepLabel(step.name)}
                {step.state === "failed" && ": not available"}
                {step.state === "running" && <span className="sr-only">, checking</span>}
              </motion.li>
            ))}
          </ul>
        )}
        {waiting && (
          <div className="space-y-2.5">
            <p className="text-muted">{reply.steps.length ? "Reading the results" : "Checking your records"}</p>
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        )}
        {reply.text && <div className="space-y-2.5 break-words"><Prose text={reply.text} /></div>}
        {reply.unverified.length > 0 && (
          <p className="flex gap-2 rounded-control bg-warn-soft px-3 py-2 text-sm text-warn">
            <Icon name="alert" className="mt-0.5 size-4" />
            <span>Check {reply.unverified.join(", ")} before relying on it. It did not come from your records.</span>
          </p>
        )}
        <ApprovalSlips items={reply.approvals} isOwner={session.isOwner} onDecided={settle} />
        {reply.decided.map((item, index) => (
          <p key={index} className="flex gap-2 text-sm text-muted">
            <Icon name={item.decision === "approve" ? "check" : "close"} className="mt-0.5 size-4" />
            <span><span className="font-semibold text-ink">{item.decision === "approve" ? "Confirmed and recorded" : "Cancelled"}.</span> {item.summary}</span>
          </p>
        ))}
        {!live && <Cards reply={reply} business={session.businessName} />}
        {reply.error && (
          <p role="alert" className="flex gap-2 rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">
            <Icon name="alert" className="mt-0.5 size-4" />
            <span>{reply.error}</span>
          </p>
        )}
        {reply.stopped && !reply.error && <p className="text-sm text-muted">This was stopped before it was answered.</p>}
        {failed && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" icon="retry" onClick={() => retry()}>Try again</Button>
            {(status?.live || reply.engine === "model") && <Button size="sm" onClick={() => retry(true)}>Answer without AI</Button>}
          </div>
        )}
        {!live && reply.engine && reply.text && !reply.error && !reply.stopped && <Source reply={reply} />}
        {last && !live && reply.suggestions.length > 0 && (
          <ul aria-label="Ask next" className="flex flex-wrap gap-2 pt-1">
            {reply.suggestions.map((suggestion) => (
              <li key={suggestion} className="max-w-full">
                <button type="button" onClick={() => send(suggestion)} className="press min-h-9 max-w-full rounded-control border border-line bg-surface px-3 py-1.5 text-left text-sm font-medium break-words hover:border-brand hover:text-brand pointer-coarse:min-h-11">{suggestion}</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Before the first question: what is waiting for this person, then what they can ask. */
function Opening({ roomy }: { roomy: boolean }) {
  const { brief, send } = useCopilot();
  const { session, setLayer } = useUi();
  const topics = topicsFor(session.isManager);
  const [topic, setTopic] = useState(topics[0]!.key);
  const waiting = brief.approvals + brief.attention.length + (brief.lowStock ? 1 : 0);
  const line = "flex min-h-11 w-full items-center gap-3 px-3.5 py-2 text-left hover:bg-sunken";
  const go = <Icon name="right" className="size-4 shrink-0 text-muted" />;
  return (
    <div className={roomy ? "my-auto py-6" : ""}>
      <Mark className={`text-brand ${roomy ? "size-12" : "size-9"}`} />
      <h2 className={`display mt-3 leading-tight ${roomy ? "text-3xl" : "text-2xl"}`}>{waiting ? `${waiting} thing${waiting === 1 ? " needs" : "s need"} you at ${session.businessName}` : `Nothing is waiting at ${session.businessName}`}</h2>
      <p className="mt-2 max-w-[52ch] text-pretty text-muted">I&rsquo;m your operations manager. I look things up in your records, show what each answer rests on, and draft entries. Nothing is recorded until a person confirms it.</p>
      {waiting > 0 && (
        <ul className="mt-4 divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
          {brief.approvals > 0 && <li><Link href="/approvals" onClick={() => setLayer(null)} className={line}><span className="min-w-0 flex-1 font-medium">{brief.approvals === 1 ? "1 request waits" : `${brief.approvals} requests wait`} for a decision</span>{go}</Link></li>}
          {brief.attention.slice(0, 3).map((item) => (
            <li key={item.href + item.note}>
              <Link href={item.href} onClick={() => setLayer(null)} className={line}><span className="min-w-0 flex-1"><span className="block truncate font-medium">{item.title}</span><span className={`block text-sm ${item.late ? "text-danger" : "text-muted"}`}>{item.note}</span></span>{go}</Link>
            </li>
          ))}
          {brief.lowStock > 0 && <li><button type="button" onClick={() => send("Which products are running low?")} className={line}><span className="min-w-0 flex-1 font-medium">{brief.lowStock === 1 ? "1 product is" : `${brief.lowStock} products are`} running low</span>{go}</button></li>}
        </ul>
      )}
      <div className="mt-5 overflow-x-auto pb-1"><Segmented label="What to ask about" options={topics.map(({ key, label }) => ({ value: key, label }))} value={topic} onChange={setTopic} className="min-w-full" /></div>
      <ul className={`mt-2 grid gap-2 ${roomy ? "@2xl:grid-cols-2" : ""}`}>
        {topics.find(({ key }) => key === topic)!.questions.map((question) => (
          <li key={question}>
            <button type="button" onClick={() => send(question)} className="press flex min-h-11 w-full items-center justify-between gap-3 rounded-control border border-line bg-surface px-3.5 py-2 text-left font-medium hover:border-brand hover:text-brand">
              {question}
              <Icon name="right" className="size-4 shrink-0 text-muted" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Thread({ roomy = false }: { roomy?: boolean }) {
  const { messages, busy, send, stop, history } = useCopilot();
  const [draft, setDraft] = useState("");
  const [recording, setRecording] = useState(false);
  useEffect(() => { if (typeof window !== 'undefined' && sessionStorage.getItem('voice:open') === '1') { sessionStorage.removeItem('voice:open'); setRecording(true); } }, []);
  const scroller = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);

  // Follow the answer until its question reaches the top, so a long one is read from its start. Scrolling by hand ends it.
  const following = useRef(true);
  useEffect(() => {
    const box = scroller.current;
    const question = box?.querySelectorAll<HTMLElement>("[data-question]");
    if (!box || !question?.length || !following.current) return;
    const top = question[question.length - 1]!.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - 16;
    box.scrollTop = Math.min(top, box.scrollHeight);
  }, [messages]);
  useEffect(() => {
    following.current = true;
  }, [messages.length]);

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (busy || !draft.trim()) return;
    send(draft);
    setDraft("");
    if (field.current) field.current.style.height = "";
  }

  const column = roomy ? "mx-auto w-full max-w-3xl" : "";
  return (
    <div className="flex h-full min-h-0 flex-col">
      <StatusBar />
      <div ref={scroller} onWheel={() => (following.current = false)} onTouchMove={() => (following.current = false)} className="@container min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-5" aria-live="polite">
        {history && <div className={column}><History /></div>}
        <div hidden={history} className={`${column} ${messages.length ? "space-y-6" : "flex min-h-full flex-col justify-end"}`}>
          {messages.length === 0 && <Opening roomy={roomy} />}
          {messages.map((message, index) => (
            <motion.div key={index} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", stiffness: 380, damping: 34 }}>
              {message.role === "user" ? (
                <p data-question className="ml-auto w-fit max-w-[85%] rounded-card rounded-br-sm bg-brand px-3.5 py-2 break-words whitespace-pre-wrap text-on-brand">{message.text}</p>
              ) : (
                <Answer reply={message} live={busy && index === messages.length - 1} last={index === messages.length - 1} />
              )}
            </motion.div>
          ))}
        </div>
      </div>
      <form onSubmit={submit} className="border-t border-line px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-4">
        <div className={`${column} flex items-end gap-1 rounded-card border border-line-strong/60 bg-surface p-1.5 transition-[border-color,box-shadow] focus-within:border-brand focus-within:shadow-[0_0_0_3px_var(--brand-soft)]`}>
          <textarea
            ref={field}
            rows={1}
            value={draft}
            aria-label="Ask TILLWISE"
            placeholder="Ask, or say what happened"
            maxLength={4000}
            onChange={(event) => {
              setDraft(event.target.value);
              event.target.style.height = "auto";
              event.target.style.height = `${Math.min(event.target.scrollHeight, 160)}px`;
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) submit(event);
            }}
            className="max-h-40 min-h-10 min-w-0 flex-1 resize-none bg-transparent px-2.5 py-2 leading-6 outline-none placeholder:text-muted pointer-coarse:min-h-11 pointer-coarse:py-2.5"
          />
          <IconButton name="mic" label={recording ? "Close voice" : "Say what happened"} aria-pressed={recording} onClick={() => setRecording((current) => !current)} className={recording ? "bg-brand text-on-brand hover:bg-brand-hover" : undefined} />
          {busy ? (
            <IconButton name="stop" label="Stop answering" onClick={stop} className="bg-sunken text-ink" />
          ) : (
            <IconButton name="send" label="Send" type="submit" disabled={!draft.trim()} className={draft.trim() ? "bg-brand text-on-brand hover:bg-brand-hover hover:text-on-brand" : "opacity-50"} />
          )}
        </div>
        {recording && (
          <div className={`${column} mt-3`}>
            <VoiceRecorder
              autoStart
              onTranscript={(result) => {
                setRecording(false);
                setDraft((current) => (current.trim() ? `${current} ${result.transcript}` : result.transcript));
                requestAnimationFrame(() => field.current?.focus());
              }}
              onCancel={() => setRecording(false)}
            />
            <p className="mt-2 text-xs text-muted">The transcript lands in the box above. Nothing is recorded until you send it and confirm the preview.</p>
          </div>
        )}
      </form>
    </div>
  );
}
