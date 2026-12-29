import type { CategoryKey } from "@/documents/categories";

export interface NewFile {
  businessId: string;
  documentId: string;
  /** What the person's file was called. A store may show it to people, and must never use it as a path. */
  fileName: string;
  /** A built-in category, or "custom". */
  kind: CategoryKey | "custom";
  bytes: Buffer;
  mimeType: string;
}

/** What a store says about a file it holds. */
export interface StoredFile {
  id: string;
  name: string;
  sizeBytes: number;
  /** SHA-1 of the bytes, which is the fingerprint Box works out for itself. */
  sha1: string;
  modifiedAt: string | null;
  /** Where a person would find it, as in "TILLWISE / Businesses / TW-1A2B / Invoices". */
  folder: string[];
}

/**
 * Where the bytes of a document live. Everything known about it stays in Postgres; a store only takes bytes and gives
 * them back by the id it chose. Callers must first check that the document belongs to the business asking.
 */
export interface FileStore {
  name: string;
  /** False when files are only as safe as one disk, which the screens then say. */
  durable: boolean;
  /** Keeps the bytes and answers with the id to find them by. Either the whole file is kept, or it throws. */
  put(file: NewFile): Promise<string>;
  get(id: string): Promise<Buffer>;
  /** Keeps the bytes as a newer version of a file already there, and answers with the id of the new version. */
  putVersion?(id: string, file: NewFile): Promise<string>;
  about?(id: string): Promise<StoredFile>;
  /** Makes the business's folders if need be, and lists what is in them. */
  list?(businessId: string): Promise<StoredFile[]>;
}
