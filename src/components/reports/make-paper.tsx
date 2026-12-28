"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useRef, useState } from "react";
import { toast } from "sonner";
import { command } from "@/client/api";
import type { IconName } from "@/components/icons";
import { Button } from "@/components/ui/button";
import type { ReportKind, ReportOptions, ReportParams } from "@/reports/catalogue";

/** Makes a paper from a record and opens it. Made again, it becomes the next revision and the earlier one is kept. */
export function useMakeReport() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const attempt = useRef({ body: "", key: "" });
  async function make(kind: ReportKind, params: ReportParams, options?: ReportOptions) {
    if (busy) return;
    const input = { kind, params, ...(options && { options }) };
    const body = JSON.stringify(input);
    if (attempt.current.body !== body) attempt.current = { body, key: crypto.randomUUID() };
    setBusy(true);
    try {
      const outcome = await command("generate_report", input, attempt.current.key);
      attempt.current = { body: "", key: "" };
      if (outcome.status === "executed") router.push(`/reports/${(outcome.result as { reportId: string }).reportId}`);
      router.refresh();
    } catch (failure) {
      toast.error((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return { make, busy };
}

export function MakePaper({ kind, params, options, children, variant, size = "sm", icon }: { kind: ReportKind; params: ReportParams; options?: ReportOptions; children: ReactNode; variant?: "primary" | "secondary"; size?: "sm" | "md"; icon?: IconName }) {
  const { make, busy } = useMakeReport();
  return <Button size={size} variant={variant} icon={icon} busy={busy} onClick={() => make(kind, params, options)}>{children}</Button>;
}
