"use client";

import { initials } from "@/core/text";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { openDemo, switchBusiness } from "@/client/api";
import { Mark } from "@/components/brand";
import { Icon } from "@/components/icons";
import { Chip } from "@/components/ui/states";
import { Menu, MenuItem, MenuLabel, MenuLine } from "@/components/ui/menu";

export interface Workspace {
  id: string;
  name: string;
  role: string;
  isDemo: boolean;
}

function Badge({ name, busy }: { name: string; busy?: boolean }) {
  return (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-till text-xs font-bold text-on-till">
      {busy ? <Mark busy className="size-4" /> : initials(name)}
    </span>
  );
}

export function WorkspaceSwitcher({ current, workspaces, collapsed = false }: { current: Workspace; workspaces: Workspace[]; collapsed?: boolean }) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [sending, setSending] = useState(false);
  const busy = sending || refreshing;

  const choose = (id: string) => id !== current.id && move(() => switchBusiness(id));

  async function move(send: () => Promise<{ name: string }>) {
    setSending(true);
    try {
      const { name } = await send();
      startRefresh(() => router.refresh());
      toast.success(`Now working in ${name}`);
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setSending(false);
    }
  }

  return (
    <Menu
      align="start"
      className="min-w-64"
      trigger={
        <button
          type="button"
          aria-label={`Business: ${current.name}. Switch business`}
          className="press flex h-13 w-full items-center gap-2.5 overflow-hidden rounded-control border border-line bg-page px-2 text-left hover:border-line-strong data-[state=open]:border-line-strong"
        >
          <Badge name={current.name} busy={busy} />
          <span className={`min-w-0 flex-1 transition-opacity duration-200 ${collapsed ? "opacity-0" : ""}`}>
            <span className="block truncate text-sm font-semibold">{current.name}</span>
            <span className="block text-xs text-muted capitalize">{current.isDemo ? "Demo shop" : current.role}</span>
          </span>
          {!collapsed && <Icon name="switch" className="size-4 text-muted" />}
        </button>
      }
    >
      <MenuLabel>Your businesses</MenuLabel>
      {workspaces.map((workspace) => (
        <MenuItem key={workspace.id} onSelect={() => choose(workspace.id)}>
          <Badge name={workspace.name} />
          <span className="min-w-0 flex-1 truncate font-medium">{workspace.name}</span>
          {workspace.isDemo && <Chip tone="warn">Demo</Chip>}
          {workspace.id === current.id && <Icon name="check" className="size-4 text-brand" />}
        </MenuItem>
      ))}
      {workspaces.every((workspace) => workspace.isDemo) && (
        <>
          <MenuLine />
          <MenuItem onSelect={() => router.push("/onboarding")}>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand"><Icon name="plus" className="size-4" /></span>
            <span className="min-w-0"><span className="block font-medium">Set up your own business</span><span className="block text-sm text-muted">Takes about a minute</span></span>
          </MenuItem>
        </>
      )}
      {!workspaces.some((workspace) => workspace.isDemo) && (
        <>
          <MenuLine />
          <MenuItem onSelect={() => { toast("Setting up a demo shop", { description: "Ten weeks of invented trading. This takes a few seconds." }); move(() => openDemo()); }}>
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-warn-soft text-warn"><Icon name="box" className="size-4" /></span>
            <span className="min-w-0"><span className="block font-medium">Try a demo shop</span><span className="block text-sm text-muted">Invented records, kept apart from yours</span></span>
          </MenuItem>
        </>
      )}
    </Menu>
  );
}
