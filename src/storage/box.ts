/**
 * Box, through the Sprites connector. The gateway adds the Box credential, so none is ever held here.
 * Upload: https://developer.box.com/guides/uploads/direct/file
 * Download: https://developer.box.com/guides/downloads/file
 *
 * One Box account holds every business's files and the connector is not limited to a folder, so a Box id proves
 * nothing: only call this for a document already read under the business's own scope.
 *
 * Not yet called against real Box. docs/DOCUMENTS.md lists what to set up and check before switching to it.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { AppError } from "@/core/errors";
import { connectorUrl } from "@/integrations/gateway";
import type { FileStore } from "./types";

const TIMEOUT_MS = 60_000;
const uploaded = z.object({ entries: z.array(z.object({ id: z.string().regex(/^\d+$/) })).min(1) });

const refused = (action: string, status: number) =>
  new AppError("unavailable", status === 429 ? "Box is busy. Try again in a minute" : `Box could not ${action} the file (it answered ${status})`);

export function boxStore({ folderId = "0", baseUrl = () => connectorUrl(["box"]) }: { folderId?: string; baseUrl?: () => Promise<string> } = {}): FileStore {
  async function call(path: string, init?: RequestInit) {
    const base = await baseUrl();
    try {
      return await fetch(`${base}${path}`, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new AppError("unavailable", "Box did not answer. Try again in a moment");
    }
  }
  return {
    name: "box",
    durable: true,
    async put({ businessId, bytes, mimeType }) {
      // Names must be unique in a folder. The person's own file name stays in Postgres.
      const attributes = { name: `${businessId}_${randomUUID()}`, parent: { id: folderId } };
      const form = new FormData();
      // Box refuses the upload unless `attributes` comes before `file`.
      form.append("attributes", JSON.stringify(attributes));
      form.append("file", new Blob([new Uint8Array(bytes)], { type: mimeType }), attributes.name);
      const response = await call("/files/content", { method: "POST", body: form });
      if (!response.ok) throw refused("keep", response.status);
      const parsed = uploaded.safeParse(await response.json().catch(() => null));
      if (!parsed.success) throw new AppError("unavailable", "Box gave an answer TILLWISE does not understand");
      return parsed.data.entries[0]!.id;
    },
    async get(id) {
      if (!/^\d+$/.test(id)) throw new AppError("not_found", "File not found");
      // Box answers with a redirect to a short-lived address, which fetch follows.
      const response = await call(`/files/${id}/content`);
      if (response.status === 404) throw new AppError("not_found", "The file is missing from Box");
      // 202 means Box is still preparing the file and has sent no bytes.
      if (response.status !== 200) throw refused("send", response.status);
      return Buffer.from(await response.arrayBuffer());
    },
  };
}
