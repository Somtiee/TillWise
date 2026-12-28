"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, type ReactNode, useContext, useRef, useState } from "react";
import type { TurnEvent } from "@/agent/turn";
import type { ApprovalItem } from "@/components/approval-slips";
import { useUi } from "@/components/shell/ui-state";

export interface Reply {
  role: "assistant";
  text: string;
  /** Labels of the records it looked at, in order. */
  steps: { name: string; ok: boolean }[];
  approvals: ApprovalItem[];
  /** What happened to proposals decided in this thread, in order. */
  decided: { summary: string; decision: "approve" | "reject" }[];
  unverified: string[];
  error?: string;
  stopped?: boolean;
}
export type ThreadMessage = { role: "user"; text: string } | Reply;

interface Copilot {
  messages: ThreadMessage[];
  busy: boolean;
  send: (text: string) => void;
  stop: () => void;
  reset: () => void;
  /** Moves a proposal from waiting to decided, wherever the thread is showing. */
  settle: (item: ApprovalItem, decision: "approve" | "reject") => void;
  /** Opens the copilot wherever the person is and asks. */
  ask: (text: string) => void;
}

const Context = createContext<Copilot | null>(null);
const blank = (): Reply => ({ role: "assistant", text: "", steps: [], approvals: [], decided: [], unverified: [] });

/** One conversation for the whole app, so the side panel and the full page always show the same thread. */
export function CopilotProvider({ children }: { children: ReactNode }) {
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const conversation = useRef<string | undefined>(undefined);
  const abort = useRef<AbortController | null>(null);
  const router = useRouter();
  const path = usePathname();
  const { setLayer } = useUi();

  const update = (change: (reply: Reply) => Reply) =>
    setMessages((current) => current.map((message, index) => (index === current.length - 1 && message.role === "assistant" ? change(message) : message)));

  function receive(event: TurnEvent | { error: { message: string } }) {
    if ("error" in event) return update((reply) => ({ ...reply, error: event.error.message }));
    switch (event.type) {
      case "text":
        return update((reply) => ({ ...reply, text: reply.text + event.text }));
      case "tool":
        // Text before a lookup is a separate thought from the answer that follows it.
        return update((reply) => ({ ...reply, steps: [...reply.steps, { name: event.name, ok: event.ok }], text: reply.text && !reply.text.endsWith("\n") ? `${reply.text}\n\n` : reply.text }));
      case "approval":
        router.refresh();
        return update((reply) => ({
          ...reply,
          approvals: [...reply.approvals, { id: event.approvalId, summary: event.summary, level: event.level, requestedVia: "agent", requestedBy: "you", requestedByMe: true }],
        }));
      case "done":
        conversation.current = event.conversationId;
        return update((reply) => ({ ...reply, unverified: event.unverifiedAmounts }));
    }
  }

  async function send(input: string) {
    const text = input.trim();
    if (!text || busy) return;
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    setMessages((current) => [...current, { role: "user", text }, blank()]);
    try {
      const response = await fetch("/api/copilot", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, conversationId: conversation.current }),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        const body = await response.json().catch(() => null);
        return update((reply) => ({ ...reply, error: body?.error?.message ?? "The copilot could not answer. Try again." }));
      }
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop()!;
        for (const line of lines) if (line) receive(JSON.parse(line));
      }
    } catch {
      update((reply) => (controller.signal.aborted ? { ...reply, stopped: true } : { ...reply, error: "The connection dropped before the answer finished." }));
    } finally {
      if (abort.current === controller) {
        abort.current = null;
        setBusy(false);
      }
    }
  }

  const value: Copilot = {
    messages,
    busy,
    send,
    stop: () => abort.current?.abort(),
    reset() {
      abort.current?.abort();
      abort.current = null;
      conversation.current = undefined;
      setBusy(false);
      setMessages([]);
    },
    settle: (item, decision) =>
      setMessages((current) =>
        current.map((message) =>
          message.role === "assistant" && message.approvals.some(({ id }) => id === item.id)
            ? { ...message, approvals: message.approvals.filter(({ id }) => id !== item.id), decided: [...message.decided, { summary: item.summary, decision }] }
            : message,
        ),
      ),
    ask(text) {
      setLayer(path === "/copilot" ? null : "copilot");
      void send(text);
    },
  };
  return <Context value={value}>{children}</Context>;
}

export function useCopilot(): Copilot {
  const value = useContext(Context);
  if (!value) throw new Error("useCopilot needs CopilotProvider");
  return value;
}
