"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { command, query } from "@/client/api";

/** Sends one entry. Retrying an unchanged form reuses its key, so a lost reply can't record the entry twice. */
export function useSubmit(name: string, onDone: () => void) {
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
      if (outcome.status === "executed") toast.success("Recorded", { description: outcome.summary });
      else toast("Waiting for approval", { description: `${outcome.summary}. ${outcome.reason}.` });
      onDone();
      router.refresh();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return { submit, busy, error };
}

export function useList<T>(name: string, input: object = {}) {
  const [rows, setRows] = useState<T[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = JSON.stringify(input);
  useEffect(() => {
    const abort = new AbortController();
    query<T[]>(name, JSON.parse(key), abort.signal).then(setRows, (failure: Error) => {
      if (!abort.signal.aborted) setError(failure.message);
    });
    return () => abort.abort();
  }, [name, key]);
  return { rows, error };
}
