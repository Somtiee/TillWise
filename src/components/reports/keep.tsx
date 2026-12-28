"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { post } from "@/client/api";
import { Button } from "@/components/ui/button";

/** Puts the PDF in the vault, beside the papers people uploaded. */
export function KeepReport({ reportId }: { reportId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const key = useRef("");
  return (
    <Button
      icon="documents"
      busy={busy}
      onClick={async () => {
        key.current ||= crypto.randomUUID();
        setBusy(true);
        try {
          const { documentId } = await post<{ documentId: string }>(`/api/reports/${reportId}/file`, {}, key.current);
          toast.success("Saved to your documents", { action: { label: "View", onClick: () => router.push(`/documents/${documentId}`) } });
          router.refresh();
        } catch (failure) {
          key.current = "";
          toast.error((failure as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      Save to documents
    </Button>
  );
}
