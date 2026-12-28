"use client";

import { Button } from "@/components/ui/button";
import { useCopilot } from "./provider";
import { Thread } from "./thread";

/** The same conversation as the side panel, with the whole page to itself. */
export function CopilotPage() {
  const { messages, reset } = useCopilot();
  return (
    <div className="flex h-[calc(100dvh-var(--topbar)-1px-var(--tabbar)-env(safe-area-inset-bottom)-env(safe-area-inset-top))] flex-col lg:h-[calc(100dvh-var(--topbar)-1px)]">
      <header className={messages.length ? "flex items-center justify-between gap-3 border-b border-line px-4 py-2 sm:px-6" : "sr-only"}>
        <h1 className="font-semibold">AI Copilot</h1>
        {messages.length > 0 && <Button variant="ghost" size="sm" icon="plus" onClick={reset}>New chat</Button>}
      </header>
      <div className="min-h-0 flex-1"><Thread roomy /></div>
    </div>
  );
}
