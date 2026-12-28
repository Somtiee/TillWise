"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export interface ApprovalItem {
  id: string;
  summary: string;
  level: "confirm" | "owner";
  requestedVia: "user" | "agent" | "system";
  requestedBy: string;
  requestedByMe: boolean;
}

export function ApprovalList({ items, isOwner }: { items: ApprovalItem[]; isOwner: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function decide(id: string, decision: "approve" | "reject") {
    setBusy(id);
    setErrors(({ [id]: _, ...rest }) => rest);
    try {
      const response = await fetch(`/api/approvals/${id}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      if (!response.ok) {
        const { error } = await response.json();
        setErrors((current) => ({ ...current, [id]: error.message }));
      }
      router.refresh();
    } catch {
      setErrors((current) => ({ ...current, [id]: "No connection. Check the list before trying again." }));
    } finally {
      setBusy(null);
    }
  }

  if (items.length === 0) return <p className="text-muted">Nothing is waiting for a decision.</p>;
  return (
    <ul className="divide-y divide-line">
      {items.map((item) => {
        const canApprove = isOwner || (item.requestedByMe && item.level === "confirm");
        const canReject = isOwner || item.requestedByMe;
        return (
          <li key={item.id} className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="break-words">{item.summary}</p>
              <p className="text-sm break-words text-muted">
                {item.requestedVia === "agent" ? "Proposed by the copilot for " : "Requested by "}
                {item.requestedByMe ? "you" : item.requestedBy}
                {!canApprove && ". Waiting for the owner"}
              </p>
              {errors[item.id] && (
                <p role="alert" className="mt-1 text-sm text-danger">
                  {errors[item.id]}
                </p>
              )}
            </div>
            <div className="flex shrink-0 gap-2">
              {canReject && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => decide(item.id, "reject")}
                  className="min-h-11 flex-1 rounded-md border border-line px-4 disabled:opacity-50 sm:flex-none"
                >
                  Reject
                </button>
              )}
              {canApprove && (
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => decide(item.id, "approve")}
                  className="min-h-11 flex-1 rounded-md bg-brand px-4 font-medium text-on-brand disabled:opacity-50 sm:flex-none"
                >
                  {busy === item.id ? "Saving" : "Approve"}
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
