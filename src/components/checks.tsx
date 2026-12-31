"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { command, post } from "@/client/api";
import { Button } from "@/components/ui/button";

export function RunChecks() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    try {
      const { ran } = await post<{ ran: { status: string }[] }>("/api/background");
      const failed = ran.filter(({ status }) => status === "failed").length;
      if (failed) toast.error(`${failed} of ${ran.length} checks failed`);
      else toast.success("Checks are up to date");
    } catch (failure) {
      toast.error((failure as Error).message);
    } finally {
      setBusy(false);
      router.refresh();
    }
  }
  return <Button variant="primary" busy={busy} onClick={run}>Run them now</Button>;
}

export function ChecksSwitch({ on }: { on: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function set(next: boolean) {
    setBusy(true);
    try {
      await command("set_background_work", { on: next }, crypto.randomUUID());
      toast.success(next ? "Scheduled checks are on" : "Scheduled checks are off");
      router.refresh();
    } catch (failure) {
      toast.error((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-surface px-4 py-3">
      <p className="text-pretty">{on ? "Scheduled checks are on for this business." : "Scheduled checks are off. Nothing is looked over until you switch them on."}</p>
      <Button size="sm" busy={busy} onClick={() => set(!on)}>{on ? "Switch off" : "Switch on"}</Button>
    </div>
  );
}
