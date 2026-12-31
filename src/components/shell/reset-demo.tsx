"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { openDemo } from "@/client/api";

/** Two presses, so that a stray tap does not throw away what someone was trying out. */
export function ResetDemo() {
  const router = useRouter();
  const [asked, setAsked] = useState(false);
  const [sending, setSending] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const busy = sending || refreshing;
  async function reset() {
    setSending(true);
    toast("Setting up a fresh demo shop", { description: "This takes a few seconds." });
    try {
      await openDemo(true);
      startRefresh(() => { router.push("/"); router.refresh(); });
      toast.success("The demo shop is as new");
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setSending(false);
      setAsked(false);
    }
  }
  const link = "press min-h-9 rounded-control px-2 font-semibold underline underline-offset-2 disabled:opacity-60";
  if (!asked) return <button type="button" className={link} onClick={() => setAsked(true)}>Start again</button>;
  return (
    <span className="flex items-center gap-1">
      <button type="button" className={link} disabled={busy} onClick={reset}>{busy ? "Setting up…" : "Yes, a fresh shop"}</button>
      {!busy && <button type="button" className={link} onClick={() => setAsked(false)}>Keep this one</button>}
    </span>
  );
}
