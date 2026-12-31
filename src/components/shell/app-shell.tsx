"use client";

import { MotionConfig } from "motion/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Tooltip } from "radix-ui";
import { type CSSProperties, type ReactNode, useState } from "react";
import { Toaster } from "sonner";
import type { ApprovalItem } from "@/components/approval-slips";
import { Mark } from "@/components/brand";
import { CopilotPanel } from "@/components/copilot/panel";
import { CopilotProvider } from "@/components/copilot/provider";
import { EntryHost } from "@/components/entry/host";
import { Icon } from "@/components/icons";
import { Button, IconButton } from "@/components/ui/button";
import { CommandMenu } from "./command-menu";
import { NavDrawer, QuickActions, TabBar } from "./mobile-nav";
import type { AttentionItem } from "@/components/attention";
import { type LowStock, Notifications } from "./notifications";
import { SIDEBAR_COOKIE, type Theme } from "./preferences";
import { type Profile, ProfileMenu } from "./profile-menu";
import { Sidebar } from "./sidebar";
import { ThemeProvider, useTheme } from "./theme";
import { type Session, UiProvider, useUi } from "./ui-state";
import { ResetDemo } from "./reset-demo";
import { type Workspace, WorkspaceSwitcher } from "./workspace-switcher";

interface ShellProps {
  session: Session;
  profile: Profile;
  current: Workspace;
  workspaces: Workspace[];
  approvals: ApprovalItem[];
  lowStock: LowStock[];
  attention: AttentionItem[];
  theme: Theme;
  sidebarClosed: boolean;
  children: ReactNode;
}

export function AppShell(props: ShellProps) {
  return (
    <MotionConfig reducedMotion="user">
      <Tooltip.Provider delayDuration={250}>
        <ThemeProvider initial={props.theme}>
          {/* Switching business starts every sheet and the copilot conversation afresh. */}
          <UiProvider key={props.current.id} session={props.session}>
            <CopilotProvider brief={{ approvals: props.approvals.length, attention: props.attention, lowStock: props.lowStock.length }}>
              <Frame {...props} />
            </CopilotProvider>
          </UiProvider>
        </ThemeProvider>
      </Tooltip.Provider>
    </MotionConfig>
  );
}

function Frame({ session, profile, current, workspaces, approvals, lowStock, attention, sidebarClosed, children }: ShellProps) {
  const { layer, setLayer } = useUi();
  const { theme } = useTheme();
  const path = usePathname();
  const [collapsed, setCollapsed] = useState(sidebarClosed);
  const onCopilotPage = path === "/copilot";
  const panelOpen = layer === "copilot" && !onCopilotPage;

  function toggleSidebar() {
    const next = !collapsed;
    setCollapsed(next);
    document.documentElement.dataset.sidebar = next ? "closed" : "open";
    document.cookie = `${SIDEBAR_COOKIE}=${next ? "closed" : "open"}; path=/; max-age=31536000; samesite=lax`;
  }

  return (
    <>
      <a href="#main" className="fixed top-2 left-2 z-[60] -translate-y-20 rounded-control bg-brand px-4 py-2 font-semibold text-on-brand focus:translate-y-0">Skip to content</a>
      <Sidebar collapsed={collapsed} onToggle={toggleSidebar} switcher={<WorkspaceSwitcher current={current} workspaces={workspaces} collapsed={collapsed} />} />

      <div
        className={`flex flex-col transition-[padding] duration-300 ease-out lg:pl-(--sidebar) xl:pr-(--panel) print:p-0! ${onCopilotPage ? "h-dvh" : "min-h-dvh"}`}
        style={{ "--panel": panelOpen ? "25rem" : "0rem" } as CSSProperties}
      >
        <header className="print:hidden sticky top-0 z-20 border-b border-line bg-surface pt-[env(safe-area-inset-top)]">
          <div className="flex h-(--topbar) items-center gap-1.5 px-2 sm:px-4 lg:px-6">
            <IconButton name="menu" label="Open menu" onClick={() => setLayer("nav")} className="lg:hidden" />
            <Link href="/" className="min-w-0 truncate pr-2 font-semibold sm:max-w-52 sm:shrink-0 lg:hidden">{current.name}</Link>
            <button
              type="button"
              onClick={() => setLayer("search")}
              className="press hidden h-10 w-full max-w-md items-center gap-2.5 rounded-control border border-line bg-page px-3 text-left text-muted hover:border-line-strong sm:flex"
            >
              <Icon name="search" className="size-[1.15rem]" />
              <span className="flex-1 truncate">Search or jump to</span>
              <kbd className="rounded border border-line bg-surface px-1.5 font-sans text-xs">/</kbd>
            </button>
            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              <IconButton name="search" label="Search" onClick={() => setLayer("search")} className="sm:hidden" />
              <Notifications approvals={approvals} lowStock={lowStock} attention={attention} isOwner={session.isOwner} />
              {!onCopilotPage && (
                <span className="hidden sm:contents">
                  <Button aria-expanded={panelOpen} onClick={() => setLayer(panelOpen ? null : "copilot")} className="h-10! border-brand! text-brand">
                    <Mark className="size-4" />
                    Ask copilot
                  </Button>
                </span>
              )}
              <ProfileMenu profile={profile} />
            </div>
          </div>
        </header>
        {session.isDemo && (
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-warn-soft px-4 py-2 text-center text-sm text-warn print:hidden">
            <p className="flex items-center gap-2"><Icon name="alert" className="size-4 shrink-0" /><span><strong className="font-semibold">Demo shop.</strong> Everything here is invented.<span className="hidden sm:inline"> Nothing you do reaches your own business.</span></span></p>
            {session.isOwner && <ResetDemo />}
          </div>
        )}
        <main
          id="main"
          tabIndex={-1}
          className={`@container flex-1 outline-none ${onCopilotPage ? "min-h-0 pb-[calc(var(--tabbar)+env(safe-area-inset-bottom))] lg:pb-0" : "mx-auto w-full max-w-[90rem] px-4 pt-5 pb-[calc(var(--tabbar)+2.5rem+env(safe-area-inset-bottom))] sm:px-6 sm:pt-7 lg:px-8 lg:pb-12"}`}
        >
          {children}
        </main>
      </div>

      <TabBar />
      <NavDrawer switcher={<WorkspaceSwitcher current={current} workspaces={workspaces} />} />
      <QuickActions />
      <CommandMenu />
      <CopilotPanel />
      <EntryHost />
      <Toaster
        theme={theme}
        position="top-center"
        offset={76}
        mobileOffset={{ top: 72, left: 12, right: 12 }}
        toastOptions={{ classNames: { toast: "rounded-card! border-line! bg-raised! text-ink! shadow-pop! font-sans!", title: "font-semibold!", description: "text-muted!", success: "[&_[data-icon]]:text-ok", error: "[&_[data-icon]]:text-danger" } }}
      />
    </>
  );
}
