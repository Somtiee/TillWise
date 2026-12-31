/**
 * Proof that Box is used through the Sprites connector, made on the Sprite itself: `pnpm connectors:evidence`.
 * Discovers the connector, reads what the gateway says about it, stores, reads and versions a small file through the same
 * code the app uses, and looks for a Box credential on this machine. With `--find <sha1>` it also finds the file with that
 * fingerprint among the documents TILLWISE put in Box. Prints Markdown. Never prints a file's name or content, a Box id,
 * an account name or a key.
 */
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { connectorUrl, listConnectors, matchesConnector } from "@/integrations/gateway";
import { boxStore } from "@/storage/box";

const rows: { step: string; result: string; at: string; ms: number }[] = [];
let failed = false;
/** Addresses, ids and long codes are cut out of an error before it is shown. */
const redact = (text: string) => text.replace(/https?:\/\/\S+/g, "[address]").replace(/[A-Za-z0-9_-]{20,}/g, "[removed]").replace(/\d{8,}/g, "[id]").slice(0, 200);
async function step<T>(name: string, work: () => Promise<{ result: string; value?: T }>): Promise<T | undefined> {
  const started = Date.now();
  const at = new Date().toISOString();
  try {
    const { result, value } = await work();
    rows.push({ step: name, result, at, ms: Date.now() - started });
    return value;
  } catch (error) {
    failed = true;
    rows.push({ step: name, result: `FAILED: ${redact(error instanceof Error ? error.message : String(error))}`, at, ms: Date.now() - started });
  }
}

const sprite = JSON.parse(execFileSync("sprite-env", ["info"], { encoding: "utf8" })) as { name: string; ref: string };

await step("Discovery, `sprite-env connectors find box`", async () => {
  const found = JSON.parse(execFileSync("sprite-env", ["connectors", "find", "box"], { encoding: "utf8" })) as { match: string; connector: { access_policy: object; scopes: string; upstream_host: string }; next_step: string };
  if (found.match !== "connected") throw new Error(`The connector is ${found.match}`);
  const told = /Do not add an authorization header: the gateway attaches the credential/.test(found.next_step);
  return { result: `\`${found.match}\` to ${found.connector.upstream_host}, scope \`${found.connector.scopes}\`, allowed Sprites \`${JSON.stringify(found.connector.access_policy)}\`. ${told ? "The gateway's instructions say to send no authorization header, because it attaches the credential" : "The gateway's instructions have changed: read them"}` };
});
await step("This Sprite may use it, `GET /v1/gateway/list`", async () => {
  const { connections, restricted } = await listConnectors();
  if (!connections.some((item) => matchesConnector(item, ["box"]))) throw new Error(restricted.some((item) => matchesConnector(item, ["box"])) ? "The access policy leaves this Sprite out" : "It is not in the list");
  return { result: "Listed under `connections`, not under `restricted`" };
});

const businessId = "00000000-0000-4000-8000-000000000000"; // Made up for this check, so it gets a folder of its own.
const file = { businessId, documentId: randomUUID(), fileName: "Connection check.txt", kind: "general" as const, bytes: Buffer.from(`TILLWISE connection check ${randomUUID()}`), mimeType: "text/plain" };
const sha1 = (bytes: Uint8Array) => createHash("sha1").update(bytes).digest("hex");
const store = boxStore();
const id = await step("Upload a file", async () => ({ value: await store.put(file), result: `Box stored ${file.bytes.length} bytes` }));
if (id) {
  await step("Ask Box what it holds", async () => {
    const { sha1: said } = (await store.about!(id)) as { sha1: string };
    if (said !== sha1(file.bytes)) throw new Error("Box holds something else");
    return { result: `Box reports the fingerprint of the file that was sent (SHA-1 ${said.slice(0, 12)}…)` };
  });
  await step("Download it again", async () => {
    if (!file.bytes.equals(await store.get(id))) throw new Error("The file came back changed");
    return { result: "Byte for byte the same" };
  });
  await step("Upload a newer version", async () => {
    const newer = Buffer.from("A newer version");
    const next = await store.putVersion!(id, { ...file, bytes: newer });
    if (!newer.equals(await store.get(next))) throw new Error("The newer version is wrong");
    return { result: "The newer version is served" };
  });
}

const wanted = process.argv[process.argv.indexOf("--find") + 1];
if (process.argv.includes("--find")) {
  await step("Find the document uploaded in TILLWISE", async () => {
    const base = await connectorUrl(["box"]);
    const folders = ["0"];
    for (let looked = 0; folders.length && looked < 400; looked += 1) {
      const response = await fetch(`${base}/2.0/folders/${folders.shift()}/items?limit=1000&fields=id,type,sha1`, { signal: AbortSignal.timeout(20_000) });
      if (!response.ok) throw new Error(`Box answered ${response.status}`);
      for (const entry of ((await response.json()) as { entries: { id: string; type: string; sha1?: string }[] }).entries) {
        if (entry.type === "folder") folders.push(entry.id);
        if (entry.sha1 === wanted) return { result: `Box holds a file with the same fingerprint as the one uploaded in the app (SHA-1 ${wanted!.slice(0, 12)}…)` };
      }
    }
    throw new Error("No file with this fingerprint is in Box");
  });
}

await step("Look for a Box credential on the Sprite", async () => {
  const names = new Set([...Object.keys(process.env), ...readFileSync(".env", "utf8").split("\n").flatMap((line) => /^\s*([A-Z][A-Z0-9_]*)\s*=/.exec(line)?.[1] ?? [])]);
  const about = [...names].filter((name) => /BOX/.test(name) && name !== "BOX_FOLDER_ID");
  if (about.length) throw new Error(`These settings look like one: ${about.join(", ")}`);
  return { result: `None among the ${names.size} setting names the app can see. The app calls \`sprite.internal\` and sends no authorization header` };
});

console.log(`| | |\n|---|---|\n| Connector | Box |\n| Sprite | \`${sprite.name}\`, reference \`${sprite.ref}\` |\n| Result | ${failed ? "**Failed**" : "Passed"} |\n`);
console.log("| Step | Result | Time (UTC) | Took |\n|---|---|---|---|");
for (const row of rows) console.log(`| ${row.step} | ${row.result} | ${row.at} | ${row.ms} ms |`);
process.exit(failed ? 1 : 0);
