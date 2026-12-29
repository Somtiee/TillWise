"use client";

import { Button } from "@/components/ui/button";
import { useCopilot } from "./provider";
import { Thread } from "./thread";

/** The same conversation as the side panel, with the whole page to itself. */
export function CopilotPage() {
  const { messages, reset, history, setHistory } = useCopilot();
  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-2 sm:px-6">
        <h1 className="min-w-0 flex-1 truncate font-semibold">Operations manager</h1>
        <Button variant="ghost" size="sm" icon="clock" aria-pressed={history} onClick={() => setHistory(!history)}>Earlier</Button>
        {messages.length > 0 && <Button variant="ghost" size="sm" icon="plus" onClick={reset}>New</Button>}
      </header>
      <div className="min-h-0 flex-1"><Thread roomy /></div>
    </div>
  );
}
