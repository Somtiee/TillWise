/**
 * Which model, if any, answers. Three separate things have to be true before a question is sent anywhere: the server's
 * owner has switched a provider on (COPILOT_PROVIDER), the Sprites gateway says its connector is ready, and the business's
 * owner has allowed it (terms.ts). Finding a connector is never permission to use it. In every other case the copilot
 * answers from the records without a model.
 *
 * The app holds no key and knows no gateway address or connector id: it asks the gateway each time.
 */
import type { Business } from "@/core/context";
import { AppError } from "@/core/errors";
import { CLAUDE, listConnectors, matchesConnector } from "@/integrations/gateway";
import { claudeExtras, EFFORTS, messagesAdapter } from "./claude";
import { forgetGemini, geminiAdapter, THINKING_LEVELS } from "./gemini";
import { type Adapter, ModelError } from "./model";
import { type Permission, permissionOf, type ProviderChoice, switchedOn } from "./terms";

export type ProviderState = "connected" | "not_configured" | "restricted" | "unavailable" | "usage_limit" | "temporary_failure";

export const STATE_LABELS: Record<ProviderState, string> = {
  connected: "Connected",
  not_configured: "Not configured",
  restricted: "Access restricted",
  unavailable: "Provider unavailable",
  usage_limit: "Usage limit reached",
  temporary_failure: "Temporary provider failure",
};

export interface ProviderStatus {
  provider: ProviderChoice;
  /** The provider this is about, whether or not it is in use. */
  name: string;
  model: string;
  state: ProviderState;
  /** True only when questions really are sent to this model. Nothing may name a model as answering without it. */
  live: boolean;
  detail: string;
  /** Fly's own page for connecting it. For owners. */
  setupUrl?: string;
}

/** The same, for one business. */
export interface BusinessStatus extends ProviderStatus {
  /** What the business's owner decided, or null when there is no working model to decide about. */
  permission: Permission | null;
}

interface Provider {
  name: string;
  /** Connector names in the gateway, in order of preference. */
  connectors: readonly string[];
  model: string;
  /** What people are told when the provider refuses this server. */
  refused: string;
  adapter(address: string): Adapter;
}

const env = (name: string) => process.env[name]?.trim() || undefined;

function effort<Level extends string>(levels: readonly Level[]): Level {
  const chosen = (env("COPILOT_EFFORT") ?? "medium") as Level;
  if (!levels.includes(chosen)) throw new Error(`COPILOT_EFFORT must be one of ${levels.join(", ")}`);
  return chosen;
}

const PROVIDERS: Record<ProviderChoice, () => Provider> = {
  gemini: () => {
    // All free. The first is quick and rarely busy. Larger free models are often overloaded, and allow only some 20 requests a day.
    const models = (env("COPILOT_MODEL") ?? "gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-helium").split(",").map((name) => name.trim());
    return {
      name: "Gemini",
      connectors: ["gemini"],
      model: models[0]!,
      refused: "Google refused this server. The project in Google AI Studio may need to be verified, or this Sprite may not be allowed to use the connector.",
      adapter: (address) => geminiAdapter(address, models, effort(THINKING_LEVELS)),
    };
  },
  claude: () => {
    const model = env("COPILOT_MODEL") ?? "claude-opus-5-6";
    return {
      name: "Claude",
      connectors: CLAUDE,
      model,
      refused: "This server is not allowed to use Claude.",
      adapter: (address) => messagesAdapter(address, model, claudeExtras(effort(EFFORTS))),
    };
  },
  /** Any service that speaks the same Messages interface as Claude, through a connector of its own. None has been tried yet. */
  compatible: () => {
    const name = env("COPILOT_COMPATIBLE_NAME") ?? "Another model";
    const model = env("COPILOT_MODEL") ?? "";
    return {
      name,
      connectors: [env("COPILOT_COMPATIBLE_CONNECTOR")?.toLowerCase() ?? ""],
      model,
      refused: `This server is not allowed to use ${name}.`,
      adapter: (address) => messagesAdapter(address + (env("COPILOT_COMPATIBLE_PATH") ?? ""), model),
    };
  },
};

/** With nothing switched on, Gemini is the one to describe, because its free plan is the easiest to start with. */
const choice = (): ProviderChoice => switchedOn() ?? "gemini";
const chosen = () => PROVIDERS[choice()]();

const CONNECTORS_FOR_MS = 60_000;
const FAILURE_FOR_MS = 5 * 60_000;
type Connectors = Awaited<ReturnType<typeof listConnectors>>;
let connectors: { at: number; list: Connectors | null } | null = null;
/** The last thing that went wrong with a real call. A later answer clears it, and so does time. */
let failure: { at: number; state: ProviderState; detail: string } | null = null;

/** Free: it asks the gateway which connectors exist and calls no provider. */
async function gatewayList(): Promise<Connectors | null> {
  if (!connectors || Date.now() - connectors.at > CONNECTORS_FOR_MS) {
    connectors = { at: Date.now(), list: await listConnectors().catch((error: unknown) => {
      if (error instanceof AppError) return null;
      throw error;
    }) };
  }
  return connectors.list;
}

export function forgetProviderState() {
  connectors = failure = null;
  forgetGemini();
}

const find = <Item extends { provider: string; provider_account_name?: unknown }>(list: Item[], provider: Provider) => {
  for (const name of provider.connectors) {
    const match = name && list.find((item) => matchesConnector(item as never, [name]));
    if (match) return match;
  }
};

export async function providerStatus(): Promise<ProviderStatus> {
  const provider = chosen();
  const { name, model } = provider;
  const list = await gatewayList();
  const about = (state: ProviderState, detail: string, live = false, more: Partial<ProviderStatus> = {}): ProviderStatus => ({ provider: choice(), name, model, state, detail, live, ...more });

  if (!list) return about("unavailable", "The Sprites connector gateway did not answer, so there is no way to reach a model from here.");
  if (find(list.connections, provider)?.gateway_base_url) {
    if (!switchedOn()) return about("connected", `${name} is connected to this server but not switched on. No question is sent to it.`);
    if (!model) return about("not_configured", "No model has been chosen for this provider.");
    if (failure && Date.now() - failure.at < FAILURE_FOR_MS) return about(failure.state, failure.detail, true);
    return about("connected", `Questions go to ${name} for each business whose owner allows it.`, true);
  }
  const denied = find(list.restricted, provider);
  if (denied) return about("restricted", `A ${name} connector exists, but this server may not use it. ${denied.access_reason ?? "Its access policy leaves this Sprite out."}`);
  return about("not_configured", `No ${name} connector has been set up for this server.`, false, { setupUrl: find(list.available, provider)?.setup_url ?? undefined });
}

export async function businessStatus(business: Business): Promise<BusinessStatus> {
  const status = await providerStatus();
  if (!status.live) return { ...status, permission: null };
  const permission = permissionOf(business);
  if (permission === "yes") return { ...status, permission };
  const why =
    permission === "country"
      ? `${status.name}’s free plan can’t be used for a business in this country, so no question from ${business.name} is sent to it.`
      : `AI is switched off for ${business.name}, so nothing is sent to ${status.name}.`;
  return { ...status, permission, live: false, detail: why };
}

export interface LiveModel {
  name: string;
  adapter: Adapter;
  /** The provider has said that there are no questions left for now, so there is no point in asking. */
  usedUp: boolean;
}

/** The model to ask for this business, or null when the copilot has to answer without one. */
export async function liveModel(business: Business): Promise<LiveModel | null> {
  const { live, state } = await businessStatus(business);
  if (!live) return null;
  const provider = chosen();
  const address = find((await gatewayList())!.connections, provider)!.gateway_base_url!.replace(/\/$/, "");
  return { name: provider.name, adapter: provider.adapter(address), usedUp: state === "usage_limit" };
}

export const modelAnswered = () => void (failure = null);

/** Turns a provider's error into one of our states, by its status and code. The wording of an error is never relied on. */
export function modelFailed(error: unknown): { state: ProviderState; error: AppError } {
  if (!(error instanceof ModelError)) throw error;
  const { status, code } = error;
  console.error("Model request failed", status, code);
  const { name, refused } = chosen();
  const [state, detail]: [ProviderState, string] =
    status === 402 || code === "quota_exceeded" || code.includes("enforced_spend_limit_reached")
      ? ["usage_limit", `${name} has no questions left for now.`]
      : status === 401
        ? ["unavailable", `${name} did not accept this server's connection. It needs to be linked again.`]
        : status === 403
          ? ["restricted", refused]
          : status === 503 && code.includes("connection_refresh_on_hold")
            ? ["unavailable", `The link to ${name} has run out and has to be renewed in the Fly.io dashboard.`]
            : status === undefined || status === 408 || status === 429 || status >= 500
              ? ["temporary_failure", `${name} is busy or can't be reached right now.`]
              : ["unavailable", `${name} could not take this question.`];
  // One question it could not take says nothing about the next one.
  if (![400, 404, 413, 422].includes(status ?? 0)) failure = { at: Date.now(), state, detail };
  return { state, error: new AppError("unavailable", `${detail} Your records are not affected.`) };
}

/** TILLWISE's own ceiling, so that a public address can never run up a bill or use up everyone's questions at once. */
export const dailyLimit = () => {
  const limit = Number(env("COPILOT_DAILY_LIMIT") ?? 50);
  return Number.isInteger(limit) && limit >= 0 ? limit : 0;
};
