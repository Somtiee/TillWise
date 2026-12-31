/**
 * Box, through the Sprites connector. The gateway adds the Box credential, so none is ever held here, and the address of
 * the connection is asked for each time, so no connector id is written down anywhere.
 *
 * One Box account holds every business's files, and the connector may read and write all of that account: it cannot be
 * limited to a folder. So a Box id or a folder proves nothing about who owns a file. Only ever call this for a document
 * already found under the business's own scope.
 *
 * Fly's connector notes: "/2.0" is the Box API and "/upload" is for direct uploads. At most 50 MiB go up, form included, and
 * 64 MiB come down. Deleting, sharing and account settings are not passed on.
 * Upload: https://developer.box.com/reference/post-files-content
 * New version: https://developer.box.com/reference/post-files-id-content
 * Download: https://developer.box.com/reference/get-files-id-content
 * Folders: https://developer.box.com/reference/post-folders
 */
import { log } from "@/core/log";
import { createHash } from "node:crypto";
import { z } from "zod";
import { AppError } from "@/core/errors";
import { connectorUrl } from "@/integrations/gateway";
import type { FileStore, NewFile, StoredFile } from "./types";

const API = "/2.0";
const UPLOAD = "/upload";
const TIMEOUT_MS = 60_000;
const MAX_UP = 50 * 1024 * 1024;
const MAX_DOWN = 64 * 1024 * 1024;
const PAGE = 1_000;

/** Every business has all of these, whatever it has uploaded, so people browsing Box find the same places each time. */
export const FOLDERS = ["Invoices", "Receipts", "Supplier-Quotations", "Purchase-Orders", "Delivery-Notes", "Financial-Reports", "Other"] as const;
type Folder = (typeof FOLDERS)[number];
const FOLDER_OF: Partial<Record<NewFile["kind"], Folder>> = {
  sales_invoice: "Invoices", supplier_invoice: "Invoices", sales_receipt: "Receipts", expense_receipt: "Receipts", supplier_quotation: "Supplier-Quotations",
  purchase_order: "Purchase-Orders", delivery_note: "Delivery-Notes", financial_report: "Financial-Reports",
};

/** The same for as long as the business exists, and says nothing about whose it is. */
export const businessReference = (businessId: string) => `TW-${businessId.replaceAll("-", "").slice(0, 12).toUpperCase()}`;

/** A name Box takes: no slashes, nothing unprintable, no dots or spaces at the ends. The end of the document's id keeps it unlike any other. */
export function boxName(fileName: string, documentId: string): string {
  const dot = fileName.lastIndexOf(".");
  const [stem, ending] = dot > 0 ? [fileName.slice(0, dot), fileName.slice(dot)] : [fileName, ""];
  // eslint-disable-next-line no-control-regex
  const clean = stem.replace(/[\u0000-\u001f\u007f/\\]/g, " ").replace(/[^\p{L}\p{N}\p{P}\p{S} ]|[\u{10000}-\u{10ffff}]/gu, "").replace(/\s+/g, " ").replace(/^[. ]+|[. ]+$/g, "").slice(0, 150) || "Document";
  return `${clean} [${documentId.slice(-12)}]${ending.toLowerCase()}`;
}

/** Box writes "file:version", so that what a document points at stays the same even after a newer version is added. */
const splitId = (id: string) => {
  const match = /^(\d+)(?::(\d+))?$/.exec(id);
  if (!match) throw new AppError("not_found", "File not found");
  return { file: match[1]!, version: match[2] };
};

const number = z.string().regex(/^\d+$/);
const version = z.looseObject({ id: number });
const entry = z.looseObject({ id: number, sha1: z.string().nullish(), file_version: version.nullish() });
const uploaded = z.object({ entries: z.array(entry).min(1) });
const created = z.looseObject({ id: number });
const problem = z.looseObject({ code: z.string().nullish(), context_info: z.looseObject({ conflicts: z.unknown() }).nullish() });
const about = z.looseObject({
  id: number, name: z.string(), size: z.number().nullish(), sha1: z.string().nullish(), modified_at: z.string().nullish(), file_version: version.nullish(), trashed_at: z.string().nullish(),
  path_collection: z.looseObject({ entries: z.array(z.looseObject({ id: z.string(), name: z.string() })) }).nullish(),
});
const items = z.object({ total_count: z.number().nullish(), entries: z.array(z.looseObject({ type: z.string(), id: number, name: z.string() })) });
const FILE_FIELDS = "id,name,size,sha1,modified_at,file_version,path_collection,trashed_at";

/** Folder ids seen since the server started, by path. A guess to save time: when Box says one is gone, it is looked up again. */
const folderIds = new Map<string, string>();
export const forgetFolders = () => folderIds.clear();
/** Folders being found or made at this moment, so that files arriving together wait for one folder and do not race to make it. */
const underway = new Map<string, Promise<string>>();
/** Box can say that a name is taken before it shows the folder that took it, so it is asked again after each of these waits. */
const ASK_AGAIN_MS = [250, 750, 1_500];

const strange = () => new AppError("unavailable", "Box gave an answer TILLWISE does not understand");

/** Box's own explanations can name files and people, so they go to the log and never to a screen. */
async function refused(action: string, response: Response): Promise<AppError> {
  const text = (await response.text().catch(() => "")).slice(0, 2_000);
  const { status } = response;
  const code = problem.safeParse(json(text)).data?.code ?? "";
  log("error", "partner refused", { partner: "Box", action, status, said: text.slice(0, 300) });
  if (status === 401) return new AppError("unavailable", "Box no longer accepts this connection. The owner has to connect it again on Fly.io");
  if (status === 404) return new AppError("not_found", "It is not in Box any more. Someone may have moved it to the trash or taken away access");
  if (code === "storage_limit_exceeded") return new AppError("unavailable", "The Box account is full, so nothing more can be kept there");
  if (status === 403) return new AppError("unavailable", `Box does not let this connection ${action}. Check its permissions on Fly.io`);
  if (status === 413 || code === "file_size_limit_exceeded") return new AppError("invalid", "The file is too big for this Box account");
  if (status === 429) return new AppError("unavailable", "Box is busy. Try again in a minute");
  if (status >= 500) return new AppError("unavailable", "Box is having trouble. Try again in a few minutes");
  return new AppError("unavailable", `Box could not ${action} (it answered ${status})`);
}

function json(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function boxStore({ folderId = "0", baseUrl = () => connectorUrl(["box"]) }: { folderId?: string; baseUrl?: () => Promise<string> } = {}): Required<FileStore> {
  async function call(path: string, init?: RequestInit) {
    const base = await baseUrl();
    try {
      return await fetch(`${base}${path}`, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new AppError("unavailable", "Box did not answer. Try again in a moment");
    }
  }

  async function* itemsIn(folder: string, fields: string) {
    for (let offset = 0; ; offset += PAGE) {
      const response = await call(`${API}/folders/${folder}/items?fields=${fields}&limit=${PAGE}&offset=${offset}`);
      if (!response.ok) throw await refused("list a folder", response);
      const page = items.safeParse(await response.json().catch(() => null));
      if (!page.success) throw strange();
      yield* page.data.entries;
      if (page.data.entries.length < PAGE) return;
    }
  }

  /** Making it first is one request in the usual case, and Box names the folder that is in the way. */
  async function findOrMake(name: string, parentId: string): Promise<string> {
    for (let attempt = 0; ; attempt++) {
      const response = await call(`${API}/folders`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, parent: { id: parentId } }) });
      let id: string | undefined;
      if (response.ok) id = created.safeParse(await response.json().catch(() => null)).data?.id;
      else if (response.status === 409) {
        const conflicts = problem.safeParse(await response.json().catch(() => null)).data?.context_info?.conflicts;
        id = created.safeParse(Array.isArray(conflicts) ? conflicts[0] : conflicts).data?.id;
        if (!id) for await (const item of itemsIn(parentId, "id,type,name")) if (item.type === "folder" && item.name.toLowerCase() === name.toLowerCase()) id = item.id;
      } else throw await refused("make a folder", response);
      if (id) return id;
      const pause = ASK_AGAIN_MS[attempt];
      if (pause === undefined) throw strange();
      await new Promise((resolve) => setTimeout(resolve, pause));
    }
  }

  async function folder(name: string, parent: { id: string; path: string }): Promise<{ id: string; path: string }> {
    const path = `${parent.path}/${name}`;
    const seen = folderIds.get(path);
    if (seen) return { id: seen, path };
    let making = underway.get(path);
    if (!making) {
      making = findOrMake(name, parent.id).finally(() => underway.delete(path));
      underway.set(path, making);
    }
    const id = await making;
    folderIds.set(path, id);
    return { id, path };
  }

  async function home(businessId: string) {
    const top = await folder("TILLWISE", { id: folderId, path: folderId });
    return folder(businessReference(businessId), await folder("Businesses", top));
  }

  /** Someone can delete a folder in Box at any time. The ids kept here are then wrong, so they are dropped and found again once. */
  async function withFolders<T>(work: () => Promise<T>): Promise<T> {
    const guessed = folderIds.size > 0;
    try {
      return await work();
    } catch (error) {
      if (!guessed || !(error instanceof AppError) || error.code !== "not_found") throw error;
      forgetFolders();
      return work();
    }
  }

  async function send(path: string, file: NewFile, attributes: object, name: string): Promise<Response> {
    if (file.bytes.length > MAX_UP - 10_000) throw new AppError("invalid", "The file is bigger than Box takes in one go (50 MB)");
    const form = new FormData();
    // Box refuses the upload unless `attributes` comes before `file`.
    form.append("attributes", JSON.stringify(attributes));
    form.append("file", new Blob([new Uint8Array(file.bytes)], { type: file.mimeType }), name);
    return call(`${UPLOAD}${path}`, { method: "POST", body: form });
  }

  /** Box works out its own fingerprint of what arrived. Only the same one proves the whole file is there. */
  function kept(found: z.output<typeof entry>, bytes: Buffer): string {
    if (found.sha1 && found.sha1.toLowerCase() !== sha1(bytes)) throw new AppError("unavailable", "What reached Box is not the same as the file. Try again");
    return found.file_version ? `${found.id}:${found.file_version.id}` : found.id;
  }

  async function finish(response: Response, bytes: Buffer): Promise<string> {
    if (!response.ok) throw await refused("keep the file", response);
    const parsed = uploaded.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw strange();
    return kept(parsed.data.entries[0]!, bytes);
  }

  const store = {
    name: "box",
    durable: true,

    async put(file: NewFile) {
      const name = boxName(file.fileName, file.documentId);
      return withFolders(async () => {
        const parent = await folder(FOLDER_OF[file.kind] ?? "Other", await home(file.businessId));
        const response = await send("/files/content", file, { name, parent: { id: parent.id } }, name);
        if (response.status !== 409) return finish(response, file.bytes);
        // The name holds the document's id, so this is the same upload again, whose first answer never arrived.
        const same = entry.safeParse(problem.safeParse(await response.clone().json().catch(() => null)).data?.context_info?.conflicts).data;
        if (!same) throw await refused("keep the file", response);
        if (same.sha1?.toLowerCase() !== sha1(file.bytes)) throw new AppError("conflict", "Box already has a different file under this name");
        return kept(same, file.bytes);
      });
    },

    async putVersion(id: string, file: NewFile) {
      const name = boxName(file.fileName, file.documentId);
      return finish(await send(`/files/${splitId(id).file}/content`, file, { name }, name), file.bytes);
    },

    async get(id: string) {
      const { file, version } = splitId(id);
      // Box answers with a redirect to a short-lived address, which fetch follows.
      const response = await call(`${API}/files/${file}/content${version ? `?version=${version}` : ""}`);
      if (response.status === 202) throw new AppError("unavailable", "Box is still preparing this file. Try again in a moment");
      if (response.status !== 200) throw await refused("send the file", response);
      const tooBig = () => new AppError("invalid", "The file is bigger than can be fetched from Box in one go (64 MB)");
      if (Number(response.headers.get("content-length") ?? 0) > MAX_DOWN) throw tooBig();
      const bytes = Buffer.from(await response.arrayBuffer().catch(() => { throw new AppError("unavailable", "The file did not arrive whole. Try again"); }));
      if (bytes.length > MAX_DOWN) throw tooBig();
      return bytes;
    },

    async about(id: string): Promise<StoredFile> {
      const response = await call(`${API}/files/${splitId(id).file}?fields=${FILE_FIELDS}`);
      if (!response.ok) throw await refused("describe the file", response);
      const found = about.safeParse(await response.json().catch(() => null));
      if (!found.success) throw strange();
      if (found.data.trashed_at) throw new AppError("not_found", "It is in the trash of the Box account");
      return described(found.data, (found.data.path_collection?.entries ?? []).filter((step) => step.id !== "0").map((step) => step.name));
    },

    async list(businessId: string) {
      return withFolders(async () => {
        const top = await home(businessId);
        const all = await Promise.all(
          FOLDERS.map(async (name) => {
            const found: StoredFile[] = [];
            const { id } = await folder(name, top);
            for await (const item of itemsIn(id, "id,type,name,size,sha1,modified_at,file_version")) {
              const file = item.type === "file" ? about.safeParse(item).data : undefined;
              if (file) found.push(described(file, ["TILLWISE", "Businesses", businessReference(businessId), name]));
            }
            return found;
          }),
        );
        return all.flat();
      });
    },
  } satisfies FileStore;
  return store;
}

const sha1 = (bytes: Buffer) => createHash("sha1").update(bytes).digest("hex");
const described = (file: z.output<typeof about>, folder: string[]): StoredFile => ({
  id: file.file_version ? `${file.id}:${file.file_version.id}` : file.id, name: file.name, sizeBytes: file.size ?? 0, sha1: (file.sha1 ?? "").toLowerCase(), modifiedAt: file.modified_at ?? null, folder,
});
