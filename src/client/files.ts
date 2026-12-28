"use client";

import type { LinkType } from "@/documents/categories";
import { ApiError } from "./api";

export interface UploadAbout {
  category?: string;
  supplierId?: string;
  customerId?: string;
  link?: { type: LinkType; id: string };
  allowDuplicate?: boolean;
}
export type Uploaded = { status: "stored"; documentId: string } | { status: "duplicate"; existing: { id: string; title: string } };

/** What a file chooser offers. The server decides by looking inside the file. */
export const ACCEPT = ".pdf,.docx,.xlsx,.csv,.txt,.jpg,.jpeg,.png,.webp";
export const SHEETS = ".xlsx,.csv";

/** One file, as its raw bytes. XMLHttpRequest because fetch cannot say how much has been sent. */
export function uploadFile(file: File, about: UploadAbout, key: string, onProgress: (part: number) => void): { done: Promise<Uploaded>; cancel: () => void } {
  const request = new XMLHttpRequest();
  const done = new Promise<Uploaded>((resolve, reject) => {
    request.open("POST", "/api/documents");
    request.setRequestHeader("content-type", "application/octet-stream");
    request.setRequestHeader("idempotency-key", key);
    request.setRequestHeader("x-file", encodeURIComponent(JSON.stringify({ name: file.name, type: file.type, size: file.size, ...about })));
    request.responseType = "json";
    request.upload.onprogress = (event) => event.lengthComputable && onProgress(event.loaded / event.total);
    request.onload = () => {
      const body = request.response as { data?: Uploaded; error?: { message: string } } | null;
      if (request.status < 300 && body?.data) resolve(body.data);
      else reject(new ApiError(body?.error?.message ?? "The upload did not finish. Try again."));
    };
    request.onerror = () => reject(new ApiError("No connection. Check your network and try again."));
    request.onabort = () => reject(new ApiError("Stopped"));
    request.send(file);
  });
  return { done, cancel: () => request.abort() };
}
