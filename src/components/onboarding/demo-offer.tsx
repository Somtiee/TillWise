"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { openDemo } from "@/client/api";
import { Button } from "@/components/ui/button";

/** A way in for someone who wants to see the product before naming a business of their own. */
export function DemoOffer() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function open() {
    setBusy(true);
    try {
      await openDemo();
      router.push("/");
      router.refresh();
    } catch (failure) {
      toast.error((failure as Error).message);
      setBusy(false);
    }
  }
  return (
    <section className="mb-8 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-card border border-line bg-surface px-5 py-4">
      <div className="min-w-0">
        <h2 className="font-semibold">Just looking?</h2>
        <p className="text-sm text-muted">{busy ? "Setting it up. This takes a few seconds." : "Open a demo shop with ten weeks of invented trading. You can set up your own later."}</p>
      </div>
      <Button onClick={open} busy={busy}>Try a demo shop</Button>
    </section>
  );
}
