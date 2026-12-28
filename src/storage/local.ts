/**
 * Files on this server's own disk. For development, and for showing the product before Box is connected.
 * It is one copy on one machine, so it is not a safe place for a business's only copy. See docs/DOCUMENTS.md.
 */
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { AppError } from "@/core/errors";
import type { FileStore } from "./types";

const UUID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
/** Ids are made here and are only ever two UUIDs, so nothing a person types can become part of a path. */
const ID = new RegExp(`^${UUID}/${UUID}$`);

export function localStore(root: string): FileStore {
  const base = path.resolve(root);
  const locate = (id: string) => {
    if (!ID.test(id)) throw new AppError("not_found", "File not found");
    return path.join(base, ...id.split("/"));
  };
  return {
    name: "local",
    durable: false,
    async put({ businessId, bytes }) {
      const id = `${businessId}/${randomUUID()}`;
      const target = locate(id);
      await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
      // Written beside its final place and then renamed, so a half-written file can never be found under its id.
      const partial = `${target}.partial`;
      try {
        await writeFile(partial, bytes, { flag: "wx", mode: 0o600, flush: true });
        await rename(partial, target);
      } catch (error) {
        await rm(partial, { force: true });
        throw error;
      }
      return id;
    },
    async get(id) {
      try {
        return await readFile(locate(id));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new AppError("not_found", "The file is missing from storage");
        throw error;
      }
    },
  };
}
