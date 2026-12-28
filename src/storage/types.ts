export interface NewFile {
  businessId: string;
  bytes: Buffer;
  mimeType: string;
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
}
