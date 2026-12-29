/**
 * Stand-ins for the Sprites gateway, Box and Pinecone, over real HTTP and in the shapes their documentation gives. They
 * prove what TILLWISE sends and how it takes the answers. They prove nothing about the live services.
 */
import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export interface BoxFile { id: string; name: string; parent: string; versions: { id: string; bytes: Buffer }[]; trashed?: true }
export interface BoxFolder { id: string; name: string; parent: string }
export interface Indexed { id: string; text: string; fields: Record<string, unknown> }

const sha1 = (bytes: Buffer) => createHash("sha1").update(bytes).digest("hex");
/** Words that mean the same to this stand-in, so that a match by meaning can be told from a match by words. */
const MEANINGS = [["delivery", "transport", "haulage", "shipping"], ["fee", "charge", "cost"], ["warranty", "guarantee", "faulty", "broken"], ["owner", "landlord"], ["ends", "expires", "terminates"]];
const senses = (text: string) => new Set((text.toLowerCase().match(/[a-z]{3,}/g) ?? []).map((word) => MEANINGS.findIndex((group) => group.includes(word.replace(/s$/, "")) || group.includes(word))).filter((at) => at >= 0));

export async function startPartners() {
  let next = 1000;
  const state = {
    connections: ["box", "pinecone"] as string[],
    restricted: [] as string[],
    folders: [] as BoxFolder[],
    files: [] as BoxFile[],
    /** Answers the next Box or Pinecone requests with this instead. */
    fail: [] as { when: RegExp; status: number; body?: object }[],
    index: false,
    spaces: new Map<string, Map<string, Indexed>>(),
    /** Returned by the next search as if Pinecone had gone wrong and mixed businesses up. */
    planted: [] as { _id: string; _score: number; business_id?: string }[],
    requests: [] as { method: string; path: string; headers: IncomingMessage["headers"]; body: Buffer }[],
  };
  const json = (response: ServerResponse, status: number, body: object = {}) => void response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  const describe = (file: BoxFile) => {
    const latest = file.versions.at(-1)!;
    const steps: { id: string; name: string }[] = [];
    for (let at = state.folders.find((folder) => folder.id === file.parent); at; at = state.folders.find((folder) => folder.id === at!.parent)) steps.unshift({ id: at.id, name: at.name });
    return { type: "file", id: file.id, name: file.name, size: latest.bytes.length, sha1: sha1(latest.bytes), modified_at: "2026-12-29T10:00:00-08:00", file_version: { type: "file_version", id: latest.id }, path_collection: { total_count: steps.length + 1, entries: [{ id: "0", name: "All Files" }, ...steps] }, trashed_at: null };
  };

  function box(method: string, url: URL, headers: IncomingMessage["headers"], body: Buffer, response: ServerResponse) {
    const path = url.pathname;
    const upload = /^\/upload\/files\/(?:(\d+)\/)?content$/.exec(path);
    if (method === "POST" && upload) {
      const boundary = /boundary=(.+)$/.exec(headers["content-type"]!)![1]!;
      const parts = body.toString("latin1").split(`--${boundary}`).slice(1, -1).map((part) => {
        const at = part.indexOf("\r\n\r\n");
        return { head: part.slice(0, at), bytes: Buffer.from(part.slice(at + 4, -2), "latin1") };
      });
      if (!parts[0]?.head.includes('name="attributes"') || !parts[1]?.head.includes('name="file"')) return json(response, 400, { code: "metadata_after_file_contents" });
      const attributes = JSON.parse(parts[0].bytes.toString()) as { name: string; parent?: { id: string } };
      const version = { id: String(next++), bytes: parts[1].bytes };
      if (upload[1]) {
        const file = state.files.find((item) => item.id === upload[1] && !item.trashed);
        if (!file) return json(response, 404, { code: "not_found" });
        file.versions.push(version);
        return json(response, 200, { total_count: 1, entries: [describe(file)] });
      }
      if (!state.folders.some((folder) => folder.id === attributes.parent!.id)) return json(response, 404, { code: "not_found" });
      const same = state.files.find((file) => file.parent === attributes.parent!.id && file.name === attributes.name && !file.trashed);
      if (same) return json(response, 409, { code: "item_name_in_use", context_info: { conflicts: describe(same) } });
      const file = { id: String(next++), name: attributes.name, parent: attributes.parent!.id, versions: [version] };
      state.files.push(file);
      return json(response, 201, { total_count: 1, entries: [describe(file)] });
    }
    if (method === "POST" && path === "/2.0/folders") {
      const { name, parent } = JSON.parse(body.toString());
      if (parent.id !== "0" && !state.folders.some((folder) => folder.id === parent.id)) return json(response, 404, { code: "not_found" });
      const same = state.folders.find((folder) => folder.parent === parent.id && folder.name === name);
      if (same) return json(response, 409, { code: "item_name_in_use", context_info: { conflicts: [{ type: "folder", id: same.id, name }] } });
      const folder = { id: String(next++), name, parent: parent.id };
      state.folders.push(folder);
      return json(response, 201, { type: "folder", ...folder });
    }
    const items = /^\/2\.0\/folders\/(\d+)\/items$/.exec(path);
    if (method === "GET" && items) {
      if (items[1] !== "0" && !state.folders.some((folder) => folder.id === items[1])) return json(response, 404, { code: "not_found" });
      const entries = [...state.folders.filter((folder) => folder.parent === items[1]).map((folder) => ({ type: "folder", id: folder.id, name: folder.name })), ...state.files.filter((file) => file.parent === items[1] && !file.trashed).map(describe)];
      return json(response, 200, { total_count: entries.length, entries });
    }
    const file = /^\/2\.0\/files\/(\d+)(\/content)?$/.exec(path);
    const found = file && state.files.find((item) => item.id === file[1] && !item.trashed);
    if (method === "GET" && file && !found) return json(response, 404, { type: "error", status: 404, code: "not_found" });
    if (method === "GET" && found && !file![2]) return json(response, 200, describe(found));
    if (method === "GET" && found) {
      const wanted = url.searchParams.get("version");
      const version = wanted ? found.versions.find((item) => item.id === wanted) : found.versions.at(-1);
      if (!version) return json(response, 404, { code: "not_found" });
      return void response.writeHead(302, { location: `/dl/${found.id}/${version.id}` }).end();
    }
    json(response, 404);
  }

  function pinecone(method: string, path: string, headers: IncomingMessage["headers"], body: Buffer, response: ServerResponse) {
    if (headers["x-pinecone-api-version"] !== "2026-10") return json(response, 400, { error: { code: "INVALID_ARGUMENT" } });
    const input = body.length ? JSON.parse(body.toString()) : null;
    if (method === "POST" && path === "/indexes") {
      state.index = true;
      return json(response, 201, { name: input.name, status: { ready: false } });
    }
    if (!state.index) return json(response, 404, { error: { code: "NOT_FOUND" } });
    if (method === "GET" && path === "/indexes/tillwise-documents") return json(response, 200, { name: "tillwise-documents", schema: { fields: { text: { type: "string", embed: { model: "llama-text-embed-v2" }, store_text: false } } }, status: { ready: true, state: "Ready" } });
    const action = /^\/indexes\/tillwise-documents\/namespaces\/([^/]+)\/documents\/(upsert|search|delete)$/.exec(path);
    if (!action) return json(response, 404);
    const space = state.spaces.get(action[1]!) ?? new Map<string, Indexed>();
    if (action[2] === "upsert") {
      if (input.documents.length > 96) return json(response, 400, { error: { code: "INVALID_ARGUMENT", reason: "TOO_MANY_DOCUMENTS" } });
      for (const { _id, text, ...fields } of input.documents) space.set(_id, { id: _id, text, fields });
      state.spaces.set(action[1]!, space);
      return json(response, 202, { upserted_count: input.documents.length });
    }
    if (action[2] === "delete") {
      state.spaces.delete(action[1]!);
      return json(response, 202);
    }
    const asked = senses(input.score_by[0].query);
    const matches = [...space.values()]
      .filter(({ fields }) => fields.business_id === input.filter.business_id.$eq && input.filter.document_id.$in.includes(fields.document_id))
      .map(({ id, text, fields }) => ({ _id: id, _score: [...senses(text)].filter((sense) => asked.has(sense)).length * 0.3, business_id: fields.business_id, document_id: fields.document_id }))
      .filter((match) => match._score > 0)
      .sort((a, b) => b._score - a._score);
    json(response, 200, { matches: [...state.planted.splice(0), ...matches].slice(0, input.top_k) });
  }

  const server = createServer(async (request, response) => {
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(part as Buffer);
    const body = Buffer.concat(parts);
    const url = new URL(request.url!, "http://stand-in");
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    if (url.pathname === "/v1/gateway/list") {
      const setup_url = (type: string) => `https://fly.io/dashboard/test/sprites/connectors/new?type=${type}`;
      return json(response, 200, {
        connections: state.connections.map((provider) => ({ provider, provider_account_name: null, gateway_base_url: `${base}/conn/${provider}`, scopes: provider === "box" ? "root_readwrite" : null, manage_url: "https://fly.io/dashboard/test/sprites/connectors/1" })),
        restricted: state.restricted.map((provider) => ({ provider, access_reason: "This Sprite is not on its list." })),
        available: ["box", "pinecone"].filter((provider) => !state.connections.includes(provider)).map((provider) => ({ provider, setup_url: setup_url(provider) })),
      });
    }
    const download = /^\/dl\/(\d+)\/(\d+)$/.exec(url.pathname);
    if (download) return void response.writeHead(200).end(state.files.find((file) => file.id === download[1])!.versions.find((version) => version.id === download[2])!.bytes);
    const partner = /^\/conn\/(box|pinecone)(\/.*)$/.exec(url.pathname);
    if (!partner) return json(response, 404);
    state.requests.push({ method: request.method!, path: partner[2]! + url.search, headers: request.headers, body });
    const failing = state.fail.findIndex((item) => item.when.test(`${request.method} ${partner[2]}`));
    if (failing >= 0) {
      const { status, body: answer } = state.fail.splice(failing, 1)[0]!;
      return json(response, status, answer);
    }
    url.pathname = partner[2]!;
    return partner[1] === "box" ? box(request.method!, url, request.headers, body, response) : pinecone(request.method!, partner[2]!, request.headers, body, response);
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  return { state, gateway: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/gateway`, stop: () => { server.closeAllConnections(); server.close(); } };
}
