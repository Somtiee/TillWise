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
const listSchema = z.looseObject({
  connections: z.array(connectorSchema).default([]),
  restricted: z.array(connectorSchema).default([]),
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
export const matchesConnector = (connector: Connector, name: string) =>
  [connector.provider, connector.provider_account_name].some((value) => value?.toLowerCase() === name);

export async function connectorUrl(name: string): Promise<string> {
  const { connections, restricted } = await listConnectors();
  const url = connections.find((connector) => matchesConnector(connector, name))?.gateway_base_url;
  if (url) return url.replace(/\/$/, "");
  const denied = restricted.find((connector) => matchesConnector(connector, name));
  throw new AppError(
    "unavailable",
    denied
      ? `This Sprite may not use the ${name} connector: ${denied.access_reason ?? "check its access policy"}`
      : `No ${name} connector is set up for this Sprite`,
  );
}
