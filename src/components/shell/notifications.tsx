"use client";

import Link from "next/link";
import { Popover } from "radix-ui";
import { useState } from "react";
import { type ApprovalItem, ApprovalSlips } from "@/components/approval-slips";
import { type AttentionItem, AttentionList } from "@/components/attention";
import { Icon } from "@/components/icons";
import { IconButton } from "@/components/ui/button";
import { MENU } from "@/components/ui/menu";

export interface LowStock {
  id: string;
  name: string;
  unit: string;
  onHand: string;
  reorderLevel: string;
}

/** Everything that needs a person right now, read from the live records rather than from stored messages. */
export function Notifications({ approvals, lowStock, attention, isOwner }: { attention: AttentionItem[]; approvals: ApprovalItem[]; lowStock: LowStock[]; isOwner: boolean }) {
  const [open, setOpen] = useState(false);
  const total = approvals.length + lowStock.length + attention.length;
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <IconButton name="bell" label={total ? `Notifications: ${total} need attention` : "Notifications"} className={total ? "[&>svg]:animate-[ring_900ms_ease-out_900ms]" : ""} count={total} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={8} collisionPadding={12} className={`${MENU} flex max-h-[min(36rem,75dvh)] w-[25rem] flex-col p-0`}>
          <h2 className="px-4 pt-4 pb-2 font-semibold">Needs attention</h2>
          <div className="min-h-0 overflow-y-auto px-4 pb-4">
            {total === 0 && <p className="pb-2 text-muted">Nothing is waiting. Approvals, late payments, deliveries and low stock show up here.</p>}
            {approvals.length > 0 && <ApprovalSlips items={approvals} isOwner={isOwner} />}
            {attention.length > 0 && <div className="-mx-4 sm:-mx-5"><AttentionList items={attention.slice(0, 8)} onOpen={() => setOpen(false)} /></div>}
            {lowStock.length > 0 && (
              <ul className={`divide-y divide-line ${approvals.length || attention.length ? "mt-1 border-t border-line" : ""}`}>
                {lowStock.map((item) => (
                  <li key={item.id}>
                    <Link href="/inventory?show=low" onClick={() => setOpen(false)} className="-mx-2 flex items-center gap-3 rounded-control px-2 py-2.5 hover:bg-sunken">
                      <span className="flex size-9 items-center justify-center rounded-lg bg-warn-soft text-warn"><Icon name="inventory" /></span>
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{item.name} is running low</span>
                        <span className="block text-sm text-muted">{item.onHand} {item.unit} left, reorder at {item.reorderLevel}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="grid grid-cols-2 divide-x divide-line border-t border-line">
            <Link href="/reminders" onClick={() => setOpen(false)} className="px-4 py-3 text-center font-semibold text-brand hover:bg-sunken">All reminders</Link>
            <Link href="/approvals" onClick={() => setOpen(false)} className="px-4 py-3 text-center font-semibold text-brand hover:bg-sunken">All approvals</Link>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
