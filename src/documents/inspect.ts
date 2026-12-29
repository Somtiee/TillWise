/**
 * Decides what an uploaded file really is, from its bytes. The name and the type the browser sends are only claims:
 * all three must agree before anything is kept.
 */
import path from "node:path";
import { unzipSync } from "fflate";
import { AppError } from "@/core/errors";

export type Family = "pdf" | "word" | "excel" | "csv" | "text" | "image";

export interface FileType {
  family: Family;
  mimeType: string;
  extensions: readonly string[];
  /** Other names browsers and systems give the same thing. Windows calls a CSV an Excel file. */
  aliases: readonly string[];
}

const OFFICE = "application/vnd.openxmlformats-officedocument";
const TYPES = {
  pdf: { family: "pdf", mimeType: "application/pdf", extensions: ["pdf"], aliases: ["application/x-pdf"] },
  docx: { family: "word", mimeType: `${OFFICE}.wordprocessingml.document`, extensions: ["docx"], aliases: ["application/zip", "application/x-zip-compressed"] },
  xlsx: { family: "excel", mimeType: `${OFFICE}.spreadsheetml.sheet`, extensions: ["xlsx"], aliases: ["application/zip", "application/x-zip-compressed"] },
  csv: { family: "csv", mimeType: "text/csv", extensions: ["csv"], aliases: ["application/vnd.ms-excel", "application/csv", "text/x-csv", "text/plain", "text/comma-separated-values"] },
  txt: { family: "text", mimeType: "text/plain", extensions: ["txt"], aliases: [] },
  jpeg: { family: "image", mimeType: "image/jpeg", extensions: ["jpg", "jpeg"], aliases: ["image/jpg", "image/pjpeg"] },
  png: { family: "image", mimeType: "image/png", extensions: ["png"], aliases: ["image/x-png"] },
  webp: { family: "image", mimeType: "image/webp", extensions: ["webp"], aliases: [] },
} satisfies Record<string, FileType>;

export const EXTENSIONS = Object.values(TYPES).flatMap((type) => type.extensions);
export const familyOf = (mimeType: string): Family => Object.values(TYPES).find((type) => type.mimeType === mimeType)?.family ?? "text";

const MAX_UNZIPPED = 100 * 1024 * 1024;
const MAX_ENTRIES = 5_000;
const invalid = (message: string) => new AppError("invalid", message);

/** The biggest file accepted, in bytes. MAX_UPLOAD_MB changes it, up to 49: Box takes 50 MiB at once, and the form around the file counts. */
export function maxUploadBytes(): number {
  const wanted = Number(process.env.MAX_UPLOAD_MB);
  const megabytes = Number.isFinite(wanted) && wanted > 0 ? Math.min(wanted, 49) : 20;
  return Math.floor(megabytes * 1024 * 1024);
}

/** The name a person sees, with any folders, control characters and direction tricks taken out. Never used as a path. */
export function displayName(name: string): string {
  const last = name.split(/[\\/]/).at(-1)!;
  // eslint-disable-next-line no-control-regex
  const clean = last.replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").replace(/\s+/g, " ").trim();
  const extension = path.extname(clean).slice(0, 12);
  return clean.length > 180 ? clean.slice(0, 180 - extension.length) + extension : clean;
}

function officeType(bytes: Buffer): FileType | null {
  let size = 0;
  let entries = 0;
  let files: Record<string, Uint8Array>;
  try {
    // Unpacked once with hard limits, so a small file that swells to gigabytes is refused before anything else opens it.
    files = unzipSync(bytes, {
      filter(entry) {
        size += entry.originalSize;
        entries += 1;
        if (size > MAX_UNZIPPED || entries > MAX_ENTRIES) throw invalid("This file unpacks to far more than its size and cannot be accepted");
        return true;
      },
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw invalid("This file is damaged or incomplete. Save it again and retry");
  }
  const names = Object.keys(files);
  if (names.some((name) => /vbaproject|\.(bin|exe|dll|js|vbs|scr)$/i.test(name) && !/printerSettings/i.test(name))) {
    throw invalid("Files with macros or programs inside are not accepted. Save a copy without them (.docx or .xlsx)");
  }
  const contents = files["[Content_Types].xml"];
  if (!contents) return null;
  const kinds = new TextDecoder().decode(contents);
  if (kinds.includes(`${OFFICE}.wordprocessingml.document.main+xml`)) return TYPES.docx;
  if (kinds.includes(`${OFFICE}.spreadsheetml.sheet.main+xml`)) return TYPES.xlsx;
  return null;
}

export function decodeText(bytes: Buffer): string | null {
  if (bytes.length >= 2 && ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff))) {
    return new TextDecoder(bytes[0] === 0xff ? "utf-16le" : "utf-16be").decode(bytes);
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Older Excel saves CSV in the Windows alphabet.
    text = new TextDecoder("windows-1252").decode(bytes);
  }
  // eslint-disable-next-line no-control-regex
  return /[\u0000-\u0008\u000e-\u001a\u001c-\u001f]/.test(text) ? null : text;
}

const starts = (bytes: Buffer, ...signature: number[]) => signature.every((byte, index) => bytes[index] === byte);

function typeOfBytes(bytes: Buffer, extension: string): FileType | null {
  if (bytes.subarray(0, 1024).includes("%PDF-")) return TYPES.pdf;
  if (starts(bytes, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return TYPES.png;
  if (starts(bytes, 0xff, 0xd8, 0xff)) return TYPES.jpeg;
  if (bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP") return TYPES.webp;
  if (starts(bytes, 0x50, 0x4b, 0x03, 0x04)) return officeType(bytes);
  // Text has no signature. It must read as text, and must not be a web page or script wearing a .csv name.
  if (extension === "csv" || extension === "txt") {
    const text = decodeText(bytes);
    if (text !== null && !/^\s*(<!doctype|<html|<script|<svg|<\?xml|#!)/i.test(text)) return extension === "csv" ? TYPES.csv : TYPES.txt;
  }
  return null;
}

export function inspectFile(name: string, claimedType: string, bytes: Buffer): FileType & { fileName: string } {
  const fileName = displayName(name);
  const extension = path.extname(fileName).slice(1).toLowerCase();
  if (!fileName || !extension) throw invalid("The file needs a name with an ending such as .pdf");
  if (extension === "heic" || extension === "heif") throw invalid("HEIC photos are not supported yet. Save it as JPEG and try again");
  if (extension === "xls" || extension === "doc") throw invalid(`Old .${extension} files are not supported. Open it and save it as .${extension}x`);
  if (!EXTENSIONS.includes(extension)) throw invalid(`.${extension} files are not accepted. Use PDF, Word, Excel, CSV, text, JPG, PNG or WebP`);
  if (!bytes.length) throw invalid("The file is empty");
  if (bytes.length > maxUploadBytes()) throw invalid(`The file is bigger than ${Math.floor(maxUploadBytes() / 1024 / 1024)} MB`);
  const type = typeOfBytes(bytes, extension);
  if (!type || !type.extensions.includes(extension)) throw invalid(`This is not really a .${extension} file, so it was not kept`);
  const claimed = claimedType.split(";")[0]!.trim().toLowerCase();
  // An empty type, or "some bytes", means the browser did not know. Any other claim has to fit.
  if (claimed && claimed !== "application/octet-stream" && claimed !== type.mimeType && !type.aliases.includes(claimed)) {
    throw invalid(`The file says it is ${claimed}, but its contents are not. It was not kept`);
  }
  return { ...type, fileName };
}

/** A header that names a download, whatever letters are in the name. */
export const attachment = (fileName: string) =>
  `attachment; filename="${fileName.replace(/[^\x20-\x7e]|["\\]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(fileName).replace(/['()*]/g, (letter) => `%${letter.charCodeAt(0).toString(16)}`)}`;
