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
