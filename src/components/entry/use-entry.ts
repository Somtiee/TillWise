"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { command, query } from "@/client/api";

/**
 * Sends one entry. Retrying an unchanged form reuses its key, so a lost reply can't record the entry twice.
 * `view` gives the address of what was made, offered on the confirmation.
 */
export function useSubmit(name: string, onDone: (result?: any) => void | Promise<void>, view?: (result: any) => string) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const attempt = useRef({ body: "", key: "" });

  async function submit(input: unknown) {
    if (busy) return;
    const body = JSON.stringify(input);
    if (attempt.current.body !== body) attempt.current = { body, key: crypto.randomUUID() };
    setBusy(true);
    setError(null);
    try {
      const outcome = await command(name, input, attempt.current.key);
      if (outcome.status === "executed") {
        toast.success("Recorded", { description: outcome.summary, ...(view && { action: { label: "View", onClick: () => router.push(view(outcome.result)) } }) });
        await onDone(outcome.result);
      } else {
        toast("Waiting for approval", { description: `${outcome.summary}. ${outcome.reason}.` });
        await onDone();
      }
      router.refresh();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return { submit, busy, error };
}

/** One query's result, kept on screen while the next one loads. A slow old answer never replaces a newer one. */
export function useQuery<T>(name: string | null, input: object = {}) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = JSON.stringify(input);
  useEffect(() => {
    if (!name) return;
    const abort = new AbortController();
    query<T>(name, JSON.parse(key), abort.signal).then(
      (found) => {
        if (abort.signal.aborted) return;
        setData(found);
        setError(null);
      },
      (failure: Error) => {
        if (!abort.signal.aborted) setError(failure.message);
      },
    );
    return () => abort.abort();
  }, [name, key]);
  return { data, error };
}

export function useList<T>(name: string | null, input: object = {}) {
  const { data: rows, error } = useQuery<T[]>(name, input);
  return { rows, error };
}
