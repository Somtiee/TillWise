/**
 * Run on the Sprite: shows which connectors TILLWISE can use, and asks each connected model provider only for its list of
 * models, which is free. For Box and Pinecone it looks without changing anything. `--try-box` also puts a tiny file into a folder of its own and reads it back.
 */
import { createHash, randomUUID } from "node:crypto";
import { CLAUDE, connectorUrl, listConnectors, matchesConnector } from "@/integrations/gateway";
import { boxStore } from "@/storage/box";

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

const LOOKS = [
  { name: "Box account", connector: ["box"], path: "/2.0/folders/0?fields=id,name", headers: {} as Record<string, string> },
  { name: "Pinecone indexes", connector: ["pinecone"], path: "/indexes", headers: { "x-pinecone-api-version": "2026-10" } },
];
for (const { name, connector, path, headers } of LOOKS) {
  if (!connections.some((c) => matchesConnector(c, connector))) continue;
  const response = await fetch(`${await connectorUrl(connector)}${path}`, { headers, signal: AbortSignal.timeout(15_000) });
  console.log(`${name} through the gateway: HTTP ${response.status}`);
  if (!response.ok) {
    console.log((await response.text()).slice(0, 500));
    process.exitCode = 1;
  }
}

if (process.argv.includes("--try-box")) {
  const store = boxStore();
  // Not a business: an id made up for this one check, so it gets a folder of its own.
  const [businessId, documentId] = ["00000000-0000-4000-8000-000000000000", randomUUID()];
  const bytes = Buffer.from(`TILLWISE connection check ${documentId}`);
  const id = await store.put({ businessId, documentId, fileName: "Connection check.txt", kind: "general", bytes, mimeType: "text/plain" });
  const back = await store.get(id);
  const same = createHash("sha256").update(bytes).digest("hex") === createHash("sha256").update(back).digest("hex");
  console.log(`Box upload and download: ${same ? "the file came back whole" : "the file came back changed"}`, await store.about(id));
  if (!same) process.exitCode = 1;

  // Whether the account's plan keeps earlier versions, which the stored copies of earlier report revisions rely on.
  const next = await store.putVersion(id, { businessId, documentId, fileName: "Connection check.txt", kind: "general", bytes: Buffer.from("A newer version"), mimeType: "text/plain" });
  const newest = (await store.get(next)).toString() === "A newer version";
  const earlier = await store.get(id).then((old) => old.equals(bytes), (error: Error) => error.message);
  console.log(`Box versions: ${newest ? "the newer one is there" : "the newer one is wrong"}, and the earlier one ${earlier === true ? "can still be read" : `cannot be read (${earlier})`}`);
}
