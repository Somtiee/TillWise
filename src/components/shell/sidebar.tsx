"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Mark, Wordmark } from "@/components/brand";
import { Icon } from "@/components/icons";
import { IconButton } from "@/components/ui/button";
import { Tip } from "@/components/ui/menu";
import { direction, isCurrent, type NAV, navFor } from "./nav";
import { useUi } from "./ui-state";

export function NavIcon({ name, className = "size-5" }: { name: (typeof NAV)[number]["icon"]; className?: string }) {
  return name === "mark" ? <Mark className={`shrink-0 ${className}`} /> : <Icon name={name} className={className} />;
}

export function NavList({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const path = usePathname();
  const items = navFor(useUi().session.isManager);
  const active = items.findIndex((item) => isCurrent(item.href, path));
  return (
    <nav aria-label="Main">
      <ul className="relative space-y-0.5">
        {/* Rows are 2.75rem tall with a 0.125rem gap. */}
        <li aria-hidden className={`absolute inset-x-0 top-0 h-11 rounded-control bg-brand-soft transition-[transform,opacity] duration-350 ease-out ${active < 0 ? "opacity-0" : ""}`} style={{ transform: `translateY(${Math.max(active, 0) * 2.875}rem)` }}>
          {/* The same square tick the phone tab bar uses. */}
          <span className="absolute top-3 -left-3 h-5 w-[3px] bg-brand" />
        </li>
        {items.map((item) => {
          const current = isCurrent(item.href, path);
          return (
            <li key={item.href}>
              <Tip label={item.label} off={!collapsed}>
                <Link
                  href={item.href}
                  transitionTypes={direction(path, item.href)}
                  onClick={onNavigate}
                  aria-current={current ? "page" : undefined}
                  aria-label={collapsed ? item.label : undefined}
                  className={`group press relative flex h-11 items-center gap-3 rounded-control px-3 font-medium ${current ? "text-brand" : "text-muted hover:bg-sunken hover:text-ink"}`}
                >
                  <NavIcon name={item.icon} className="relative size-5 transition-transform duration-200 ease-out group-hover:scale-110" />
                  <span className={`relative truncate transition-opacity duration-200 ${collapsed ? "opacity-0" : ""} ${current ? "font-semibold" : ""}`}>{item.label}</span>
                </Link>
              </Tip>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Desktop and laptop. The width comes from --sidebar, which the content column shares. */
export function Sidebar({ collapsed, onToggle, switcher }: { collapsed: boolean; onToggle: () => void; switcher: ReactNode }) {
  return (
    <aside className="print:hidden! fixed inset-y-0 left-0 z-30 hidden w-(--sidebar) flex-col border-r border-line bg-surface transition-[width] duration-300 ease-out lg:flex">
      <Link href="/" aria-label="TILLWISE overview" className="mx-3 flex h-(--topbar) shrink-0 items-center gap-3 overflow-hidden px-2">
        <Mark className="size-7 shrink-0 text-brand" />
        <Wordmark className={`h-[0.95rem] w-auto shrink-0 transition-opacity duration-200 ${collapsed ? "opacity-0" : ""}`} />
      </Link>
      <div className="px-3 pt-1 pb-3">{switcher}</div>
      <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-3">
        <NavList collapsed={collapsed} />
      </div>
      <div className="p-3">
        <IconButton name="sidebar" label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-expanded={!collapsed} onClick={onToggle} className="ml-0.5" />
      </div>
    </aside>
  );
}
