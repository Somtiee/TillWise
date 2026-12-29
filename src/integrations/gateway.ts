/**
 * Sprites connector gateway. It identifies the calling Sprite and adds the provider credential, so
 * TILLWISE never holds partner API keys. Reachable only from inside a Sprite.
 * https://docs.fly.io/sprites/sprites-2/connectors
 */
import { z } from "zod";
import { AppError } from "@/core/errors";

const connectorSchema = z.looseObject({
  provider: z.string(),
  provider_account_name: z.string().nullish(),
  gateway_base_url: z.string().nullish(),
  access_reason: z.string().nullish(),
  /** Box comes with one text, "root_readwrite". Others may come with a list. */
  scopes: z.union([z.array(z.string()), z.string().transform((text) => text.split(/[\s,]+/).filter(Boolean))]).nullish().catch(null),
  manage_url: z.string().startsWith("https://fly.io/").nullish().catch(null),
});
/** Something the organisation could connect, with Fly's own page for doing it. */
const availableSchema = z.looseObject({ provider: z.string(), setup: z.string().nullish(), setup_url: z.string().startsWith("https://fly.io/").nullish().catch(null) });
const listSchema = z.looseObject({
  connections: z.array(connectorSchema).default([]),
  restricted: z.array(connectorSchema).default([]),
  available: z.array(availableSchema).default([]),
});

export type Connector = z.output<typeof connectorSchema>;

const gatewayUrl = () => process.env.SPRITES_GATEWAY_URL ?? "http://sprite.internal/v1/gateway";

export async function listConnectors() {
  let response: Response;
  try {
    response = await fetch(`${gatewayUrl()}/list`, { signal: AbortSignal.timeout(5_000) });
  } catch {
    throw new AppError("unavailable", "The Sprites connector gateway is not reachable. Is this running on a Sprite?");
  }
  if (!response.ok) throw new AppError("unavailable", `The Sprites connector gateway answered ${response.status}`);
  return listSchema.parse(await response.json());
}

/** A Custom API connector is matched by the name it was given, a catalogue connector by its provider. */
export const matchesConnector = (connector: Connector, names: readonly string[]) =>
  [connector.provider, connector.provider_account_name].some((value) => value && names.includes(value.toLowerCase()));

/** Claude can be connected by linked billing ("claude") or with an API key, listed as "Anthropic". */
export const CLAUDE = ["claude", "anthropic"] as const;

/** Base URL of the first usable connector known by any of these names. */
export async function connectorUrl(names: readonly string[]): Promise<string> {
  const { connections, restricted } = await listConnectors();
  const url = connections.find((connector) => matchesConnector(connector, names))?.gateway_base_url;
  if (url) return url.replace(/\/$/, "");
  const denied = restricted.find((connector) => matchesConnector(connector, names));
  throw new AppError(
    "unavailable",
    denied
      ? `This Sprite may not use the ${names[0]} connector: ${denied.access_reason ?? "check its access policy"}`
      : `No ${names[0]} connector is set up for this Sprite`,
  );
}

/**
 * What is true of a connector now, as the gateway says. "Available" is only an offer: nothing is connected until someone
 * signs in on Fly's page, and even then the Sprite is shut out until its access policy lets it in.
 */
export interface ConnectorStatus {
  state: "connected" | "restricted" | "available" | "not_offered" | "unreachable";
  detail: string;
  /** What the connection may do, in the provider's own words. */
  scopes: string[];
  /** Fly's own pages, for the owner. */
  setupUrl?: string;
  manageUrl?: string;
}

const KEEP_MS = 60_000;
let known: { at: number; list: Awaited<ReturnType<typeof listConnectors>> | null } | null = null;

/** Free: it asks the gateway which connectors exist and calls no provider. */
export async function knownConnectors() {
  if (!known || Date.now() - known.at > KEEP_MS) {
    known = { at: Date.now(), list: await listConnectors().catch((error: unknown) => {
      if (error instanceof AppError) return null;
      throw error;
    }) };
  }
  return known.list;
}
export const forgetConnectors = () => { known = null; };

export async function connectorStatus(names: readonly string[], title: string): Promise<ConnectorStatus> {
  const list = await knownConnectors();
  if (!list) return { state: "unreachable", detail: "The Sprites connector gateway did not answer. It is only there on a Fly.io Sprite.", scopes: [] };
  const connected = list.connections.find((item) => matchesConnector(item, names) && item.gateway_base_url);
  if (connected) return { state: "connected", detail: `This server may use the ${title} connector.`, scopes: connected.scopes ?? [], manageUrl: connected.manage_url ?? undefined };
  const denied = list.restricted.find((item) => matchesConnector(item, names));
  if (denied) return { state: "restricted", detail: `A ${title} connection exists, but this server may not use it. ${denied.access_reason ?? "Its access policy leaves this Sprite out."}`, scopes: denied.scopes ?? [], manageUrl: denied.manage_url ?? undefined };
  const offer = list.available.find((item) => names.includes(item.provider.toLowerCase()));
  if (offer) return { state: "available", detail: `${title} can be connected, but nobody has done it yet.`, scopes: [], setupUrl: offer.setup_url ?? undefined };
  return { state: "not_offered", detail: `Fly.io offers this server no ${title} connector.`, scopes: [] };
}
