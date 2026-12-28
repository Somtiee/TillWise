import { AppError } from "@/core/errors";
import { boxStore } from "./box";
import { localStore } from "./local";
import type { FileStore } from "./types";

export type { FileStore } from "./types";

/** Where new files go. Production must say so in STORAGE_PROVIDER, so files never land on a disk by accident. */
export function currentStore(): FileStore {
  const chosen = process.env.STORAGE_PROVIDER ?? (process.env.NODE_ENV === "production" ? undefined : "local");
  if (!chosen) throw new AppError("unavailable", "File storage is not set up on this server, so nothing can be uploaded yet");
  return storeNamed(chosen);
}

/** A document is always read from the store it was put in, even after new files start going somewhere else. */
export function storeNamed(name: string): FileStore {
  // Kept out of the build's file tracing: this folder holds people's files and is never part of the app.
  if (name === "local") return localStore(process.env.STORAGE_DIR || ".data/files");
  if (name === "box") return boxStore({ folderId: process.env.BOX_FOLDER_ID || "0" });
  throw new AppError("unavailable", `There is no "${name}" file storage`);
}

export function storageStatus(): { ready: boolean; name: string | null; durable: boolean } {
  try {
    const { name, durable } = currentStore();
    return { ready: true, name, durable };
  } catch {
    return { ready: false, name: null, durable: false };
  }
}
