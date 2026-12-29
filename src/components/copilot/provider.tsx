"use client";

import { usePathname, useRouter } from "next/navigation";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import type { TurnEvent } from "@/agent/events";
import type { BusinessStatus } from "@/agent/provider";
import type { ConversationMessage, Engine, EvidenceCard } from "@/agent/shown";
import { query } from "@/client/api";
import type { ApprovalItem } from "@/components/approval-slips";
import type { AttentionItem } from "@/components/attention";
import { useUi } from "@/components/shell/ui-state";

export interface Reply {
  role: "assistant";
  /** Unknown until the server says who is answering. */
  engine?: Engine;
  model?: string;
  text: string;
  /** The records it looked at, in order. */
  steps: { id: string; name: string; state: "running" | "done" | "failed" }[];
  cards: EvidenceCard[];
  approvals: ApprovalItem[];
  /** What happened to proposals decided in this thread, in order. */
  decided: { summary: string; decision: "approve" | "reject" }[];
  unverified: string[];
  suggestions: string[];
  error?: string;
  stopped?: boolean;
}
export type ThreadMessage = { role: "user"; text: string } | Reply;
export type Status = BusinessStatus & { label: string };
/** What is waiting for the person, from the live records. */
export interface Brief {
  approvals: number;
  attention: AttentionItem[];
  lowStock: number;
}

interface Copilot {
  messages: ThreadMessage[];
  busy: boolean;
  brief: Brief;
  /** Null until the server has answered. Nothing may name a model before then. */
  status: Status | null;
  checkStatus: () => void;
  history: boolean;
  setHistory: (open: boolean) => void;
  open: (conversationId: string) => Promise<void>;
  send: (text: string) => void;
  /** Asks the last question again after it failed or was stopped. */
  retry: (withoutAi?: boolean) => void;
  stop: () => void;
  reset: () => void;
  /** Moves a proposal from waiting to decided, wherever the thread is showing. */
  settle: (item: ApprovalItem, decision: "approve" | "reject") => void;
  /** Opens the copilot wherever the person is and asks. */
  ask: (text: string) => void;
}

const Context = createContext<Copilot | null>(null);
const blank = (kept: Partial<Reply> = {}): Reply => ({ role: "assistant", text: "", steps: [], cards: [], approvals: [], decided: [], unverified: [], suggestions: [], ...kept });

/** Kept for this tab and this business, so that opening a record's page and coming back does not lose the conversation. */
const savedAs = (businessId: string) => `tillwise-conversation:${businessId}`;
const keepOpen = (businessId: string, id: string | undefined) => {
  try {
    if (id) sessionStorage.setItem(savedAs(businessId), id);
    else sessionStorage.removeItem(savedAs(businessId));
  } catch {
    // Storage can be switched off. The conversation is still in the history.
  }
};

const restore = (saved: ConversationMessage[]): ThreadMessage[] =>
  saved.flatMap((message, index): ThreadMessage[] => {
    if (message.role === "user") return saved[index + 1]?.role === "assistant" ? [message] : [message, blank({ stopped: true })];
    return [blank({ ...message, steps: message.steps.map(({ name, ok }, at) => ({ id: String(at), name, state: ok ? "done" : "failed" })) })];
  });

/** One conversation for the whole app, so the side panel and the full page always show the same thread. */
export function CopilotProvider({ brief, children }: { brief: Brief; children: ReactNode }) {
  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);
  const [history, setHistory] = useState(false);
  const conversation = useRef<string | undefined>(undefined);
  const abort = useRef<AbortController | null>(null);
  const router = useRouter();
  const path = usePathname();
  const { setLayer, session } = useUi();
  const remember = (id: string | undefined) => keepOpen(session.businessId, id);

  const update = (change: (reply: Reply) => Reply) =>
    setMessages((current) => current.map((message, index) => (index === current.length - 1 && message.role === "assistant" ? change(message) : message)));

  async function checkStatus() {
    try {
      const response = await fetch("/api/copilot");
      if (response.ok) setStatus((await response.json()).data);
    } catch {
      // Shown as unknown. The next answer checks again.
    }
  }

  async function open(id: string) {
    const saved = await query<{ messages: ConversationMessage[] }>("get_conversation", { conversationId: id });
    abort.current?.abort();
    abort.current = null;
    setBusy(false);
    conversation.current = id;
    remember(id);
    setMessages(restore(saved.messages));
    setHistory(false);
  }

  useEffect(() => {
    let id: string | null = null;
    try {
      id = sessionStorage.getItem(savedAs(session.businessId));
    } catch {
      return;
    }
    if (id) open(id).catch(() => remember(undefined));
    // Once, when the app opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function receive(event: TurnEvent | { error: { message: string } }) {
    if ("error" in event) return update((reply) => ({ ...reply, error: event.error.message }));
    switch (event.type) {
      case "start":
        conversation.current = event.conversationId;
        remember(event.conversationId);
        return update((reply) => ({ ...reply, engine: event.engine, model: event.model }));
      case "text":
        return update((reply) => ({ ...reply, text: reply.text + event.text }));
      case "tool": {
        const step = { id: event.id, name: event.name, state: event.state };
        return update((reply) => ({ ...reply, steps: reply.steps.some(({ id }) => id === step.id) ? reply.steps.map((old) => (old.id === step.id ? step : old)) : [...reply.steps, step] }));
      }
      case "card":
        return update((reply) => ({ ...reply, cards: [...reply.cards, event.card] }));
      case "approval":
        router.refresh();
        return update((reply) => (reply.approvals.some(({ id }) => id === event.approval.id) ? reply : { ...reply, approvals: [...reply.approvals, event.approval] }));
      case "done":
        return update((reply) => ({ ...reply, engine: event.engine, unverified: event.unverifiedAmounts, suggestions: event.suggestions }));
    }
  }

  async function answer(text: string, withoutAi: boolean) {
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    setHistory(false);
    let finished = false;
    const fail = (message: string) => update((reply) => ({ ...reply, error: reply.error ?? message }));
    try {
      const response = await fetch("/api/copilot", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, conversationId: conversation.current, ...(withoutAi && { withoutAi }) }),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) return fail((await response.json().catch(() => null))?.error?.message ?? "No answer came back. Try again.");
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop()!;
        for (const line of lines) {
          if (!line || controller.signal.aborted) continue;
          const event = JSON.parse(line);
          finished ||= event.type === "done" || "error" in event;
          receive(event);
        }
      }
      if (!finished) fail("The connection dropped before the answer finished.");
    } catch {
      // A new conversation has replaced this one, so there is nothing left to mark.
      if (abort.current !== controller) return;
      if (controller.signal.aborted) update((reply) => ({ ...reply, stopped: true }));
      else fail("The connection dropped before the answer finished.");
    } finally {
      if (abort.current === controller) {
        abort.current = null;
        setBusy(false);
      }
      void checkStatus();
    }
  }

  function send(input: string) {
    const text = input.trim();
    if (!text || busy) return;
    setMessages((current) => [...current, { role: "user", text }, blank()]);
    void answer(text, false);
  }

  const value: Copilot = {
    messages,
    busy,
    brief,
    status,
    checkStatus,
    history,
    setHistory,
    open,
    send,
    retry(withoutAi = false) {
      const [question, failed] = messages.slice(-2);
      if (busy || question?.role !== "user" || failed?.role !== "assistant") return;
      // Proposals already filed stay on the screen, because they are still waiting.
      setMessages([...messages.slice(0, -1), blank({ approvals: failed.approvals, decided: failed.decided })]);
      void answer(question.text, withoutAi);
    },
    stop: () => abort.current?.abort(),
    reset() {
      abort.current?.abort();
      abort.current = null;
      conversation.current = undefined;
      remember(undefined);
      setBusy(false);
      setHistory(false);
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
      send(text);
    },
  };
  return <Context value={value}>{children}</Context>;
}

export function useCopilot(): Copilot {
  const value = useContext(Context);
  if (!value) throw new Error("useCopilot needs CopilotProvider");
  return value;
}
