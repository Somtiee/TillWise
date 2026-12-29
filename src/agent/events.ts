import type { ApprovalItem } from "@/components/approval-slips";
import type { Engine, EvidenceCard } from "./shown";

/** What reaches the screen while a question is being answered, one JSON object a line. */
export type TurnEvent =
  | { type: "start"; conversationId: string; engine: Engine; model?: string }
  | { type: "text"; text: string }
  /** Sent when a tool starts and again when it ends, with the same id. */
  | { type: "tool"; id: string; name: string; state: "running" | "done" | "failed" }
  | { type: "card"; card: EvidenceCard }
  | { type: "approval"; approval: ApprovalItem }
  | { type: "done"; conversationId: string; engine: Engine; model?: string; unverifiedAmounts: string[]; suggestions: string[] };
