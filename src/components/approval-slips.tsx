"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { decide } from "@/client/api";
import { Button } from "@/components/ui/button";
import type { Preview } from "@/core/preview";

export interface ApprovalItem {
  id: string;
  summary: string;
  level: "confirm" | "owner";
  requestedVia: "user" | "agent" | "system";
  requestedBy: string;
  requestedByMe: boolean;
  /** What saying yes would do. Older requests have none. */
  preview?: Preview | null;
  /** The server's answer, so screens never guess from a role alone. Older items don't carry it. */
  canApprove?: boolean;
  canReject?: boolean;
}

/** The person who asked the copilot for it confirms or cancels their own request. Anyone else approves or rejects it. */
const own = (item: ApprovalItem) => item.requestedVia === "agent" && item.requestedByMe;

/** What would change if this were confirmed: worked out by really running it and undoing it, not described by a model. */
function Changes({ preview }: { preview: Preview }) {
  return (
    <div className="mt-3 border-t border-dashed border-slip-line pt-3 text-sm">
      {preview.records.length > 0 && (
        <p className="mb-2 flex flex-wrap items-center gap-x-1.5">
          <span className="text-muted">Records</span>
          {preview.records.map((record, index) => (record.href ? <Link key={index} href={record.href} className="font-medium text-brand underline underline-offset-2 pointer-coarse:py-2.5">{record.label}</Link> : <span key={index} className="font-medium">{record.label}</span>))}
        </p>
      )}
      {preview.changes.length > 0 ? (
        <dl className="space-y-1.5">
          {preview.changes.map((change) => (
            <div key={change.label} className="flex flex-wrap items-baseline justify-between gap-x-3">
              <dt className="min-w-0 break-words text-muted">{change.label}</dt>
              <dd className="ml-auto text-right tabular-nums">
                {change.after !== undefined && <><span className="text-muted">{change.before}</span><span aria-hidden> → </span><span className="sr-only"> becomes </span><span className="font-semibold">{change.after}</span> </>}
                <span className={change.after === undefined ? "font-semibold" : "text-muted"}>{change.after === undefined ? change.change : `(${change.change})`}</span>
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-muted">{preview.partial ? "Your role does not show what this changes." : "This changes no money and no stock."}</p>
      )}
    </div>
  );
}

/** Requests waiting for a person, shown as duplicate slips. A decision tears the slip off. */
export function ApprovalSlips({ items, isOwner, onDecided }: { items: ApprovalItem[]; isOwner: boolean; onDecided?: (item: ApprovalItem, decision: "approve" | "reject") => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState<{ id: string; decision: "approve" | "reject" } | null>(null);
  const [gone, setGone] = useState<Record<string, "approve" | "reject">>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function choose(item: ApprovalItem, decision: "approve" | "reject") {
    setBusy({ id: item.id, decision });
    setErrors(({ [item.id]: _, ...rest }) => rest);
    try {
      await decide(item.id, decision);
      setGone((current) => ({ ...current, [item.id]: decision }));
      if (decision === "approve") toast.success(own(item) ? "Confirmed and recorded" : "Approved and recorded", { description: item.summary });
      else toast(`${own(item) ? "Cancelled" : "Rejected"}. Nothing was recorded.`, { description: item.summary });
      onDecided?.(item, decision);
    } catch (error) {
      setErrors((current) => ({ ...current, [item.id]: (error as Error).message }));
    } finally {
      setBusy(null);
      router.refresh();
    }
  }

  return (
    <ul className="space-y-3 empty:hidden">
      <AnimatePresence initial={false}>
        {items.filter((item) => !gone[item.id]).map((item) => {
          const canApprove = item.canApprove ?? (isOwner || (item.requestedByMe && item.level === "confirm"));
          const canReject = item.canReject ?? (isOwner || item.requestedByMe);
          return (
            <motion.li
              key={item.id}
              layout="position"
              initial={{ opacity: 0, y: -12 }}
              animate={{ opacity: 1, y: 0 }}
              // Torn from the right-hand corner, then it drops away.
              exit={{ opacity: 0, rotate: 5, y: 46, x: 10, transition: { duration: 0.34, ease: [0.55, 0, 0.8, 0.4] } }}
              transition={{ type: "spring", stiffness: 380, damping: 34 }}
              style={{ transformOrigin: "0% 0%" }}
            >
              <div className="torn border-t-[3px] border-dashed border-slip-line bg-slip px-4 pt-3.5 pb-6">
                <p className="font-medium break-words">{item.summary}</p>
                <p className="mt-1 text-sm break-words text-muted">
                  {item.requestedVia === "agent" ? "Proposed by the copilot for " : "Requested by "}
                  {item.requestedByMe ? "you" : item.requestedBy}
                  {!canApprove && ". Waiting for the owner"}
                </p>
                {item.preview && <Changes preview={item.preview} />}
                {errors[item.id] && <p role="alert" className="mt-2 text-sm font-medium text-danger">{errors[item.id]}</p>}
                {(canApprove || canReject) && (
                  <div className="mt-3 flex gap-2">
                    {canApprove && (
                      <Button variant="primary" size="sm" icon="check" className="flex-1 sm:flex-none" disabled={busy !== null} busy={busy?.id === item.id && busy.decision === "approve"} onClick={() => choose(item, "approve")}>
                        {own(item) ? "Confirm" : "Approve"}
                      </Button>
                    )}
                    {canReject && (
                      <Button size="sm" className="flex-1 sm:flex-none" disabled={busy !== null} busy={busy?.id === item.id && busy.decision === "reject"} onClick={() => choose(item, "reject")}>
                        {own(item) ? "Cancel" : "Reject"}
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </motion.li>
          );
        })}
      </AnimatePresence>
    </ul>
  );
}
