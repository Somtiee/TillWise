import type { Metadata } from "next";
import { ApprovalList, type ApprovalItem } from "@/components/approval-list";
import { Panel, Shell } from "@/components/shell";
import { runQuery } from "@/core/operations";
import { listApprovals } from "@/modules/insights";
import { pageCtx } from "../page-context";

export const metadata: Metadata = { title: "Approvals" };
export const dynamic = "force-dynamic";

export default async function ApprovalsPage() {
  const ctx = await pageCtx();
  const pending = (await runQuery(ctx, listApprovals, { limit: 100 })) as ApprovalItem[];
  return (
    <Shell ctx={ctx} current="/approvals">
      <h1 className="mb-4 text-2xl font-semibold tracking-tight">Approvals</h1>
      <Panel title="Waiting for a decision">
        <ApprovalList items={pending} isOwner={ctx.role === "owner"} />
      </Panel>
    </Shell>
  );
}
