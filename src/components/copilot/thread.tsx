"use client";

import { motion } from "motion/react";
import { type FormEvent, Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ApprovalSlips } from "@/components/approval-slips";
import { Mark } from "@/components/brand";
import { Icon } from "@/components/icons";
import { useUi } from "@/components/shell/ui-state";
import { IconButton } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/states";
import { type Reply, useCopilot } from "./provider";

export const SUGGESTIONS = ["How is this month going?", "Who owes us money?", "What should I restock?", "Record 2 bags of rice sold for cash"];

const STEPS: Record<string, string> = {
  business_summary: "Totalled the period",
  daily_totals: "Compared the days",
  list_sales: "Read the sales",
  list_expenses: "Read the expenses",
  list_products: "Checked the stock",
  list_customers: "Checked the customers",
  list_approvals: "Checked the approvals",
  list_activity: "Read the history",
  record_sale: "Prepared a sale",
  record_expense: "Prepared an expense",
  record_customer_payment: "Prepared a payment",
  create_customer: "Added a customer",
  create_product: "Prepared a product",
  adjust_stock: "Prepared a stock count",
  void_sale: "Prepared a void",
  void_expense: "Prepared a void",
};

/** The copilot writes plain sentences, short lists and the odd bold word. Everything is rendered as text, never as HTML. */
function Prose({ text }: { text: string }) {
  const inline = (line: string): ReactNode =>
    line.split(/\*\*(.+?)\*\*/g).map((part, index) => (index % 2 ? <strong key={index}>{part}</strong> : <Fragment key={index}>{part}</Fragment>));
  return text.trim().split(/\n{2,}/).map((block, index) => {
    const lines = block.split("\n");
    if (lines.every((line) => /^\s*[-*•]\s/.test(line))) {
      return <ul key={index} className="list-disc space-y-1 pl-5 marker:text-muted">{lines.map((line, at) => <li key={at}>{inline(line.replace(/^\s*[-*•]\s/, ""))}</li>)}</ul>;
    }
    return <p key={index} className="whitespace-pre-line">{inline(block)}</p>;
  });
}

function Answer({ reply, live }: { reply: Reply; live: boolean }) {
  const { session } = useUi();
  const { settle } = useCopilot();
  const waiting = live && !reply.text && !reply.error;
  return (
    <div className="flex gap-3">
      <Mark busy={live} className="mt-0.5 size-6 shrink-0 text-brand" />
      <div className="min-w-0 flex-1 space-y-3" aria-busy={live}>
        {reply.steps.length > 0 && (
          <ul className="flex flex-wrap gap-1.5">
            {reply.steps.map((step, index) => (
              <motion.li key={index} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} className={`flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium ${step.ok ? "bg-sunken text-muted" : "bg-warn-soft text-warn"}`}>
                <Icon name={step.ok ? "check" : "alert"} className="size-3.5" />
                {step.ok ? (STEPS[step.name] ?? step.name.replaceAll("_", " ")) : "One lookup did not work"}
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
            <span><span className="font-semibold text-ink">{item.decision === "approve" ? "Approved" : "Rejected"}.</span> {item.summary}</span>
          </p>
        ))}
        {reply.error && (
          <p role="alert" className="flex gap-2 rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">
            <Icon name="alert" className="mt-0.5 size-4" />
            <span>{reply.error}</span>
          </p>
        )}
        {reply.stopped && <p className="text-sm text-muted">Stopped.</p>}
      </div>
    </div>
  );
}

export function Thread({ roomy = false }: { roomy?: boolean }) {
  const { messages, busy, send, stop } = useCopilot();
  const { session } = useUi();
  const [draft, setDraft] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);

  // Follow the answer as it streams, unless the person has scrolled up to read.
  useEffect(() => {
    const box = scroller.current;
    if (box && box.scrollHeight - box.scrollTop - box.clientHeight < 160) box.scrollTop = box.scrollHeight;
  }, [messages]);

  function submit(event?: FormEvent) {
    event?.preventDefault();
    if (busy || !draft.trim()) return;
    send(draft);
    setDraft("");
    requestAnimationFrame(() => {
      if (field.current) field.current.style.height = "";
      if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
    });
  }

  const column = roomy ? "mx-auto w-full max-w-3xl" : "";
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-5" aria-live="polite">
        <div className={`${column} ${messages.length ? "space-y-6" : "flex min-h-full flex-col justify-end"}`}>
          {messages.length === 0 && (
            <div className={roomy ? "my-auto py-6" : ""}>
              <Mark className={`text-brand ${roomy ? "size-14" : "size-10"}`} />
              <p className={`display mt-4 leading-tight ${roomy ? "text-3xl" : "text-2xl"}`}>What do you want to know about {session.businessName}?</p>
              <p className="mt-2 max-w-[48ch] text-muted">Answers come from your records. Anything that changes money or stock waits for a person to approve it.</p>
              <ul className={`mt-5 grid gap-2 ${roomy ? "sm:grid-cols-2" : ""}`}>
                {SUGGESTIONS.map((suggestion, index) => (
                  <li key={suggestion} className="rise" style={{ "--i": index + 2 } as React.CSSProperties}>
                    <button type="button" onClick={() => send(suggestion)} className="press flex min-h-11 w-full items-center justify-between gap-3 rounded-control border border-line bg-surface px-3.5 py-2 text-left font-medium hover:border-brand hover:text-brand">
                      {suggestion}
                      <Icon name="right" className="size-4 text-muted" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {messages.map((message, index) => (
            <motion.div key={index} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", stiffness: 380, damping: 34 }}>
              {message.role === "user" ? (
                <p className="ml-auto w-fit max-w-[85%] rounded-card rounded-br-sm bg-brand px-3.5 py-2 break-words whitespace-pre-wrap text-on-brand">{message.text}</p>
              ) : (
                <Answer reply={message} live={busy && index === messages.length - 1} />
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
            aria-label="Message the copilot"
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
          <IconButton name="mic" label="Speak" onClick={() => toast("Voice is not connected yet", { description: "Type your question for now. Speaking arrives with the voice module." })} />
          {busy ? (
            <IconButton name="stop" label="Stop answering" onClick={stop} className="bg-sunken text-ink" />
          ) : (
            <IconButton name="send" label="Send" type="submit" disabled={!draft.trim()} className={draft.trim() ? "bg-brand text-on-brand hover:bg-brand-hover hover:text-on-brand" : "opacity-50"} />
          )}
        </div>
      </form>
    </div>
  );
}
