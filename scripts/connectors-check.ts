/** Run on the Sprite: shows which connectors TILLWISE can use, and makes one free call to Claude. */
import { CLAUDE, connectorUrl, listConnectors, matchesConnector } from "@/integrations/gateway";

const WANTED = [CLAUDE, ["box"], ["pinecone"], ["deepgram"]];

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

const response = await fetch(`${await connectorUrl(CLAUDE)}/v1/models`, {
  headers: { "anthropic-version": "2023-06-01" },
  signal: AbortSignal.timeout(15_000),
});
console.log(`Claude model list through the gateway: HTTP ${response.status}`);
console.log((await response.text()).slice(0, 500));
process.exitCode = response.ok ? 0 : 1;
