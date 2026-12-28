import { zipSync } from "fflate";
import { AppError } from "@/core/errors";

export const MAX_ZIP_FILES = 50;
const MAX_ZIP_BYTES = 100 * 1024 * 1024;

/** Several files in one. Names that repeat get a number, so nothing overwrites anything when it is opened. */
export function zipFiles(files: readonly { name: string; bytes: Uint8Array }[]): Uint8Array {
  if (files.reduce((total, file) => total + file.bytes.length, 0) > MAX_ZIP_BYTES) throw new AppError("invalid", "Those files are too big to download together. Choose fewer");
  const entries: Record<string, Uint8Array> = {};
  for (const { name, bytes } of files) {
    const safe = name.replace(/[\\/:*?"<>|]/g, "-").replace(/^\.+/, "") || "file";
    const dot = safe.lastIndexOf(".");
    const [stem, ending] = dot > 0 ? [safe.slice(0, dot), safe.slice(dot)] : [safe, ""];
    let unique = safe;
    for (let copy = 2; unique in entries; copy++) unique = `${stem} (${copy})${ending}`;
    entries[unique] = bytes;
  }
  // Most documents are already compressed, so they are stored as they are.
  return zipSync(entries, { level: 1 });
}
