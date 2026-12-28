import Anthropic from "@anthropic-ai/sdk";
import { CLAUDE, connectorUrl } from "@/integrations/gateway";

/** On a Sprite, Claude is reached through a Claude connector. Elsewhere, through an API key. */
export async function copilotClient(): Promise<Anthropic> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (apiKey) return new Anthropic({ apiKey, authToken: null });
  // The gateway replaces this placeholder; the SDK refuses to send a request without a key.
  return new Anthropic({ baseURL: await connectorUrl(CLAUDE), apiKey: "sprites", authToken: null });
}

const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
type Effort = (typeof EFFORTS)[number];

export function copilotSettings(): { model: string; effort: Effort } {
  const effort = process.env.COPILOT_EFFORT ?? "medium";
  if (!EFFORTS.includes(effort as Effort)) throw new Error(`COPILOT_EFFORT must be one of ${EFFORTS.join(", ")}`);
  return { model: process.env.COPILOT_MODEL ?? "claude-opus-5-6", effort: effort as Effort };
}
