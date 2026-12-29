"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ApiError, command } from "@/client/api";
import { Button } from "@/components/ui/button";
import type { SearchStatus } from "@/documents/categories";
import { fileSize } from "./look";
import { When } from "./parts";

interface Original { store: string; file: { name: string; sizeBytes: number; modifiedAt: string | null; folder: string[] } | null }

/** Asks the store itself, there and then, whether the original is still in place. */
export function CheckOriginal({ documentId }: { documentId: string }) {
  const [state, setState] = useState<{ busy?: boolean; found?: Original; error?: string }>({});
  async function check() {
    setState({ busy: true });
    try {
      const response = await fetch(`/api/documents/${documentId}/original`);
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new ApiError(body?.error?.message ?? "It could not be checked. Try again");
      setState({ found: body.data });
    } catch (failure) {
      setState({ error: failure instanceof ApiError ? failure.message : "No connection. Check your network and try again" });
    }
  }
  return (
    <div className="space-y-2">
      <Button size="sm" busy={state.busy} onClick={check}>Check the original</Button>
      <div aria-live="polite" className="text-sm">
        {state.error && <p className="text-pretty text-danger">{state.error}. The details, the text and the history are still kept here.</p>}
        {state.found && !state.found.file && <p className="text-ok">It is in its place.</p>}
        {state.found?.file && (
          <div className="rounded-control bg-sunken px-3 py-2.5">
            <p className="font-medium text-ok">Box has it: {fileSize(state.found.file.sizeBytes)}{state.found.file.modifiedAt && <span className="font-normal text-muted">, <When at={state.found.file.modifiedAt} /></span>}</p>
            <p className="mt-1 break-words text-muted">{[...state.found.file.folder, state.found.file.name].join(" / ")}</p>
          </div>
        )}
      </div>
    </div>
  );
}

export function IndexButton({ documentId, status }: { documentId: string; status: SearchStatus }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const first = status === "pending" || status === "failed";
  async function start() {
    setBusy(true);
    try {
      await command(first ? "index_business_document" : "reindex_document", { documentId }, crypto.randomUUID());
      // It is done in the background, and usually takes a second or two.
      await new Promise((resolve) => setTimeout(resolve, 700));
      router.refresh();
    } catch (failure) {
      toast.error((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return <Button size="sm" busy={busy || status === "processing"} onClick={start}>{status === "failed" ? "Try again" : first ? "Index it now" : "Index again"}</Button>;
}
