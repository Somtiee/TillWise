"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";

export function QuotationPicker({ quotes }: { quotes: { id: string; label: string }[] }) {
  const router = useRouter();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const toggle = (id: string) => {
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const go = () => {
    const query = [...picked].map((id) => `ids=${id}`).join("&");
    router.push(`/suppliers/quotations/compare?${query}`);
  };
  const enough = picked.size >= 2 && picked.size <= 6;
  return (
    <div className="space-y-3">
      <ul className="max-h-80 space-y-2 overflow-y-auto">
        {quotes.map((quote) => (
          <li key={quote.id}>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-control border border-line px-3 hover:border-line-strong has-checked:border-brand has-checked:bg-brand-soft">
              <input
                type="checkbox"
                checked={picked.has(quote.id)}
                onChange={() => toggle(quote.id)}
                className="size-5 shrink-0 accent-(--brand)"
                disabled={!picked.has(quote.id) && picked.size >= 6}
              />
              <span className="min-w-0 flex-1 truncate font-medium">{quote.label}</span>
            </label>
          </li>
        ))}
      </ul>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm text-muted">{picked.size} chosen. Pick 2 to 6.</span>
        <Button variant="primary" size="sm" disabled={!enough} onClick={go}>Compare</Button>
      </div>
    </div>
  );
}
