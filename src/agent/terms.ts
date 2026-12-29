/**
 * Whether a business's records may be sent to a model. Nothing about a real business leaves TILLWISE until its own owner
 * has read what the provider does with it and said yes. A yes counts only for the terms that were shown: another provider,
 * or another plan, has to be asked about again.
 */
import type { Business } from "@/core/context";

const env = (name: string) => process.env[name]?.trim() || undefined;

export type ProviderChoice = "gemini" | "claude" | "compatible";

/** What the server's owner switched on. Anything but these exact words is a mistake or a no, and nothing is sent. */
export function switchedOn(): ProviderChoice | null {
  const choice = env("COPILOT_PROVIDER");
  return choice === "gemini" || choice === "claude" || choice === "compatible" ? choice : null;
}

export interface Terms {
  /** What a yes is stored as. Change it when the points below change in substance. */
  id: string;
  points: string[];
  /** What the owner ticks before switching it on. */
  agree: string;
}

const SENT = (company: string) =>
  `Questions, and the records needed to answer them, are sent to ${company}. That can include sales, profit, suppliers, customer names and what they owe.`;
const YOURS = "AI still can’t record anything by itself, and you can switch it off at any time. What was already sent can’t be called back.";

const TERMS: Record<string, Terms> = {
  "gemini-free": {
    id: "gemini-free",
    points: [
      SENT("Google"),
      "This is Google’s free plan. Google uses what it is sent to improve its products, and people at Google may read it.",
      "Google asks that nothing personal or confidential is sent on the free plan. Customer names and debts are both.",
      YOURS,
    ],
    agree: "I understand this, and I may share my customers’ and suppliers’ details this way.",
  },
  "gemini-paid": {
    id: "gemini-paid",
    points: [SENT("Google"), "This is Google’s paid plan. Google does not use what it is sent to improve its products, and keeps it for a limited time to check for misuse.", YOURS],
    agree: "I understand this, and I may share my customers’ and suppliers’ details this way.",
  },
  claude: {
    id: "claude",
    points: [SENT("Anthropic, the company behind Claude"), "Anthropic keeps what it is sent for 30 days.", YOURS],
    agree: "I understand this, and I may share my customers’ and suppliers’ details this way.",
  },
  compatible: {
    id: "compatible",
    points: [SENT("the AI service chosen for this server"), "Ask whoever runs this server what that service does with it.", YOURS],
    agree: "I understand this, and I may share my customers’ and suppliers’ details this way.",
  },
};

export const geminiPlan = () => (env("COPILOT_GEMINI_PLAN") === "paid" ? "paid" : "free");

export function currentTerms(): Terms | null {
  const choice = switchedOn();
  return choice && TERMS[choice === "gemini" ? `gemini-${geminiPlan()}` : choice]!;
}

/** Google allows only its paid plan where people in the European Economic Area, Switzerland or the United Kingdom use the app. */
const PAID_ONLY = new Set("AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO CH GB".split(" "));

export type Permission = "yes" | "off" | "country";

/** The answer the owner gave lives in the business's preferences. The demo shop's records are invented, so there it starts as a yes. */
export function permissionOf({ isDemo, country, preferences }: Pick<Business, "isDemo" | "country" | "preferences">): Permission {
  const terms = currentTerms();
  if (!terms) return "off";
  if (terms.id === "gemini-free" && PAID_ONLY.has(country)) return "country";
  return (isDemo ? preferences.ai !== "off" : preferences.ai === terms.id) ? "yes" : "off";
}
