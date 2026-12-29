/** Run on the Sprite: shows which connectors TILLWISE can use, and asks each connected model provider only for its list of models, which is free. */
import { CLAUDE, connectorUrl, listConnectors, matchesConnector } from "@/integrations/gateway";

const WANTED = [["gemini"], CLAUDE, ["box"], ["pinecone"], ["deepgram"]];

const { connections, restricted } = await listConnectors();
console.log("Connected:", connections.map((c) => `${c.provider} (${c.provider_account_name ?? "unnamed"})`).join(", ") || "none");
for (const names of WANTED) {
  const state = connections.some((c) => matchesConnector(c, names))
    ? "connected"
    : restricted.some((c) => matchesConnector(c, names))
      ? "exists, but its access policy excludes this Sprite"
      : "missing";
  console.log(`${names[0]!.padEnd(10)} ${state}`);
}

const MODELS: { name: string; connector: readonly string[]; path: string; headers: Record<string, string> }[] = [
  { name: "Gemini", connector: ["gemini"], path: "/v1beta/models?pageSize=200", headers: {} },
  { name: "Claude", connector: CLAUDE, path: "/v1/models?limit=100", headers: { "anthropic-version": "2023-06-01" } },
];
for (const { name, connector, path, headers } of MODELS) {
  if (!connections.some((c) => matchesConnector(c, connector))) continue;
  const response = await fetch((await connectorUrl(connector)).replace(/\/$/, "") + path, { headers, signal: AbortSignal.timeout(15_000) });
  const body = await response.text();
  console.log(`${name} model list through the gateway: HTTP ${response.status}`);
  console.log(response.ok ? [...body.matchAll(/"(?:name|id)":\s*"([^"]+)"/g)].map((match) => match[1]).join(", ") : body.slice(0, 500));
  if (!response.ok) process.exitCode = 1;
}
