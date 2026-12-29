/**
 * Which model, if any, answers. Two separate things have to be true before a question is sent anywhere that costs money:
 * the owner has switched a provider on (COPILOT_PROVIDER), and the Sprites gateway says its connector is ready. Finding a
 * connector is never permission to use it. In every other case the copilot answers from the records without a model.
 *
 * The app holds no key and knows no gateway address or connector id: it asks the gateway each time.
 */
import Anthropic from "@anthropic-ai/sdk";
import { AppError } from "@/core/errors";
import { CLAUDE, listConnectors, matchesConnector } from "@/integrations/gateway";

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
  /** The provider this is about, whether or not it is in use. */
  name: string;
  model: string;
  state: ProviderState;
  /** True only when questions really are sent to this model. Nothing may say "Claude" is answering without it. */
  live: boolean;
  detail: string;
  /** Fly's own page for connecting it. For owners. */
  setupUrl?: string;
  setup?: string;
}

type Message = Anthropic.Beta.BetaMessageParam;
export interface ModelRequest {
  system: string;
  tools: Anthropic.Beta.BetaTool[];
  messages: Message[];
}

interface Provider {
  name: string;
  /** Connector names in the gateway, in order of preference. */
  connectors: readonly string[];
  /** Added to the connector's address, for services that keep this interface on a path of its own. */
  path: string;
  model: string;
  /** Whatever this provider's requests need besides the conversation. */
  extras(): Partial<Parameters<Anthropic["beta"]["messages"]["stream"]>[0]>;
}

const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
type Effort = (typeof EFFORTS)[number];

const env = (name: string) => process.env[name]?.trim() || undefined;

const claude = (): Provider => ({
  name: "Claude",
  connectors: CLAUDE,
  path: "",
  model: env("COPILOT_MODEL") ?? "claude-opus-5-6",
  extras() {
    const effort = (env("COPILOT_EFFORT") ?? "medium") as Effort;
    if (!EFFORTS.includes(effort)) throw new Error(`COPILOT_EFFORT must be one of ${EFFORTS.join(", ")}`);
    return {
      // A saved conversation is continued after the tools or the instructions have been improved. Claude then leaves out
      // its own earlier reasoning instead of refusing the conversation.
      thinking: { type: "adaptive", block_binding: { prefix_mismatch_behavior: "drop_block" } },
      output_config: { effort },
      cache_control: { type: "ephemeral" },
      fallbacks: "default",
      betas: ["thinking-binding-controls-2026-08-01", "server-side-fallback-2026-07-01"],
    };
  },
});

/** Any service that speaks the same Messages interface, through a connector of its own. None has been tried yet. */
const compatible = (): Provider => ({
  name: env("COPILOT_COMPATIBLE_NAME") ?? "Another model",
  connectors: [env("COPILOT_COMPATIBLE_CONNECTOR")?.toLowerCase() ?? ""],
  path: env("COPILOT_COMPATIBLE_PATH") ?? "",
  model: env("COPILOT_MODEL") ?? "",
  extras: () => ({}),
});

/** What the owner switched on. Anything but these two words means no paid use, and a typing mistake is no exception. */
const switchedOn = () => {
  const choice = env("COPILOT_PROVIDER");
  return choice === "claude" || choice === "compatible" ? choice : null;
};
const chosen = () => (switchedOn() === "compatible" ? compatible() : claude());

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
}

const find = <Item extends { provider: string; provider_account_name?: unknown }>(list: Item[], provider: Provider) => {
  for (const name of provider.connectors) {
    const match = name && list.find((item) => matchesConnector(item as never, [name]));
    if (match) return match;
  }
};

export async function providerStatus(): Promise<ProviderStatus> {
  const provider = chosen();
  const on = switchedOn() !== null;
  const { name, model } = provider;
  const list = await gatewayList();
  const about = (state: ProviderState, detail: string, live = false, more: Partial<ProviderStatus> = {}): ProviderStatus => ({ name, model, state, detail, live, ...more });

  if (!list) return about("unavailable", "The Sprites connector gateway did not answer, so there is no way to reach a model from here.");
  if (find(list.connections, provider)?.gateway_base_url) {
    if (!on) return about("connected", `${name} is connected to this server, but paid use is switched off. No question is sent to it.`);
    if (!model) return about("not_configured", "No model has been chosen for this provider.");
    if (failure && Date.now() - failure.at < FAILURE_FOR_MS) return about(failure.state, failure.detail, true);
    return about("connected", `Questions are answered by ${name}.`, true);
  }
  const denied = find(list.restricted, provider);
  if (denied) return about("restricted", `A ${name} connector exists, but this server may not use it. ${denied.access_reason ?? "Its access policy leaves this Sprite out."}`);
  const offered = find(list.available, provider);
  return about("not_configured", `No ${name} connector has been set up for this server.`, false, { setup: offered?.setup ?? undefined, setupUrl: offered?.setup_url ?? undefined });
}

export interface LiveModel {
  name: string;
  model: string;
  stream(request: ModelRequest): ReturnType<Anthropic["beta"]["messages"]["stream"]>;
}

/** The model to ask, or null when the copilot has to answer without one. */
export async function liveModel(): Promise<LiveModel | null> {
  if (!(await providerStatus()).live) return null;
  const provider = chosen();
  const address = find((await gatewayList())!.connections, provider)!.gateway_base_url!;
  // The gateway replaces this placeholder with the real credential. The SDK will not send a request without a key.
  const client = new Anthropic({ baseURL: address.replace(/\/$/, "") + provider.path, apiKey: "sprites", authToken: null });
  return {
    name: provider.name,
    model: provider.model,
    stream: (request) => client.beta.messages.stream({ model: provider.model, max_tokens: 16_000, ...provider.extras(), ...request }),
  };
}

export const modelAnswered = () => void (failure = null);

/** Turns a provider's error into one of our states, by its status and code. The wording of an error is never relied on. */
export function modelFailed(error: unknown): AppError {
  if (!(error instanceof Anthropic.APIError)) throw error;
  console.error("Model request failed", error.status, error.type, error.errorCode);
  const at = Date.now();
  const gatewayCode = JSON.stringify(error.error ?? "");
  const { name } = chosen();
  const [state, detail]: [ProviderState, string] =
    error.status === 402 || error.errorCode === "enforced_spend_limit_reached"
      ? ["usage_limit", `${name}'s spending limit has been reached, or its account has no credit left.`]
      : error.status === 401
        ? ["unavailable", `${name} did not accept this server's connection. It needs to be linked again.`]
        : error.status === 403
          ? ["restricted", `This server is not allowed to use ${name}.`]
          : error.status === 503 && gatewayCode.includes("connection_refresh_on_hold")
            ? ["unavailable", `The link to ${name} has run out and has to be renewed in the Fly.io dashboard.`]
            : error.status === undefined || error.status === 408 || error.status === 429 || error.status >= 500
              ? ["temporary_failure", `${name} is busy or can't be reached right now.`]
              : ["unavailable", `${name} could not take this question.`];
  // One question it could not take says nothing about the next one.
  if (![400, 404, 413, 422].includes(error.status ?? 0)) failure = { at, state, detail };
  return new AppError("unavailable", `${detail} Your records are not affected.`);
}

/** TILLWISE's own ceiling, so that a public address can never run up a bill. */
export const dailyLimit = () => {
  const limit = Number(env("COPILOT_DAILY_LIMIT") ?? 50);
  return Number.isInteger(limit) && limit >= 0 ? limit : 0;
};
export function dailyLimitReached(): AppError {
  return new AppError("unavailable", `Today's limit of ${dailyLimit()} questions to ${chosen().name} has been used. TILLWISE can still answer from your records.`);
}
