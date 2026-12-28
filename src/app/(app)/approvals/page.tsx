import type { Metadata } from "next";
import { type ApprovalItem, ApprovalSlips } from "@/components/approval-slips";
import { Page } from "@/components/shell/page";
import { PageHeader } from "@/components/ui/card";
import { Empty } from "@/components/ui/states";
import { runQuery } from "@/core/operations";
import { listApprovals } from "@/modules/insights";
import { pageCtx } from "../../page-context";

export const metadata: Metadata = { title: "Approvals" };

export default async function ApprovalsPage() {
  const ctx = await pageCtx();
  const pending = (await runQuery(ctx, listApprovals, { limit: 100 })) as ApprovalItem[];
  return (
    <Page>
      <PageHeader title="Approvals" note="These have not happened yet. Nothing here touches your money or stock until someone approves it." />
      <div className="max-w-3xl">
        {pending.length === 0 ? (
          <Empty icon="approvals" title="Nothing is waiting">Entries drafted by the copilot, large expenses and stock corrections wait here.</Empty>
        ) : (
          <ApprovalSlips items={pending} isOwner={ctx.role === "owner"} />
        )}
      </div>
    </Page>
  );
}
