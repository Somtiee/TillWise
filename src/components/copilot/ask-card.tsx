"use client";

import { type FormEvent, useState } from "react";
import { Mark } from "@/components/brand";
import { IconButton } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useUi } from "@/components/shell/ui-state";
import { useCopilot } from "./provider";

const SUGGESTIONS = { manager: ["How is this month going?", "Who owes me money?", "Which products are running low?"], staff: ["What needs my attention?", "Who owes me money?", "Which products are running low?"] };

/** The copilot's place on the overview: a question typed here is answered in the panel beside the figures. */
export function AskCard() {
  const { ask, busy } = useCopilot();
  const { session } = useUi();
  const [text, setText] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!text.trim() || busy) return;
    ask(text);
    setText("");
  }
  return (
    <Card order={6}>
      <div className="flex items-center gap-3">
        <Mark busy={busy} className="size-7 text-brand" />
        <h2 className="display text-lg">Ask about your business</h2>
      </div>
      <form onSubmit={submit} className="mt-3 flex items-center gap-1 rounded-control border border-line-strong/60 bg-page p-1 transition-[border-color,box-shadow] focus-within:border-brand focus-within:shadow-[0_0_0_3px_var(--brand-soft)]">
        <input value={text} onChange={(event) => setText(event.target.value)} aria-label="Ask the copilot" placeholder="Type a question" maxLength={4000} className="h-10 min-w-0 flex-1 bg-transparent px-2.5 outline-none placeholder:text-muted pointer-coarse:h-11" />
        <IconButton name="send" label="Ask" type="submit" disabled={busy || !text.trim()} className={text.trim() ? "bg-brand text-on-brand hover:bg-brand-hover hover:text-on-brand" : "opacity-50"} />
      </form>
      <ul className="mt-3 flex flex-wrap gap-2">
        {SUGGESTIONS[session.isManager ? "manager" : "staff"].map((suggestion) => (
          <li key={suggestion}>
            <button type="button" disabled={busy} onClick={() => ask(suggestion)} className="press rounded-control bg-brand-soft px-3 py-1.5 text-sm font-medium text-brand hover:bg-brand hover:text-on-brand disabled:opacity-50 pointer-coarse:py-2.5">{suggestion}</button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
