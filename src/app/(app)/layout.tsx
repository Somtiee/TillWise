import { cookies } from "next/headers";
import { getAccount } from "@/auth/session";
import type { ApprovalItem } from "@/components/approval-slips";
import type { AttentionItem } from "@/components/attention";
import { AppShell } from "@/components/shell/app-shell";
import type { LowStock } from "@/components/shell/notifications";
import { parseTheme, SIDEBAR_COOKIE, THEME_COOKIE } from "@/components/shell/preferences";
import { hasRole, today } from "@/core/context";
import { runQuery } from "@/core/operations";
import { abilitiesOf } from "@/core/permissions";
import { needsAttention } from "@/modules/attention";
import { listApprovals } from "@/modules/insights";
import { listProducts } from "@/modules/inventory";
import { pageCtx } from "../page-context";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await pageCtx();
  const [{ profile, memberships }, approvals, lowStock, attention, store] = await Promise.all([
    getAccount(),
    runQuery(ctx, listApprovals, { limit: 20 }) as Promise<ApprovalItem[]>,
    runQuery(ctx, listProducts, { lowStockOnly: true, limit: 20 }) as Promise<LowStock[]>,
    runQuery(ctx, needsAttention, {}) as Promise<AttentionItem[]>,
    cookies(),
  ]);
  return (
    <AppShell
      session={{
        businessId: ctx.business.id,
        businessName: ctx.business.name,
        currency: ctx.business.currency,
        today: today(ctx.business.timezone),
        isDemo: ctx.business.isDemo,
        isOwner: ctx.role === "owner",
        isManager: hasRole(ctx.role, "manager"),
        abilities: abilitiesOf(ctx),
      }}
      profile={{ ...profile, role: ctx.role }}
      current={{ id: ctx.business.id, name: ctx.business.name, role: ctx.role, isDemo: ctx.business.isDemo }}
      workspaces={memberships.map(({ business, role }) => ({ id: business.id, name: business.name, role, isDemo: business.isDemo }))}
      approvals={approvals}
      lowStock={lowStock}
      attention={attention}
      theme={parseTheme(store.get(THEME_COOKIE)?.value)}
      sidebarClosed={store.get(SIDEBAR_COOKIE)?.value === "closed"}
    >
      {children}
    </AppShell>
  );
}
