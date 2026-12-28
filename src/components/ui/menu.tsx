"use client";

import { DropdownMenu, Tooltip } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";

export const MENU = "pop z-50 max-w-[calc(100vw-1.5rem)] rounded-card border border-line bg-raised p-1.5 shadow-pop outline-none";
const ITEM = "flex min-h-10 w-full cursor-pointer items-center gap-2.5 rounded-control px-2.5 text-left outline-none select-none data-[highlighted]:bg-sunken pointer-coarse:min-h-11";

export function Menu({ trigger, children, align = "end", side, className = "min-w-60" }: {
  trigger: ReactNode;
  children: ReactNode;
  align?: "start" | "end";
  side?: "top" | "right" | "bottom";
  className?: string;
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align={align} side={side} sideOffset={8} collisionPadding={12} className={`${MENU} ${className}`}>{children}</DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export const MenuItem = (props: ComponentProps<typeof DropdownMenu.Item>) => <DropdownMenu.Item {...props} className={ITEM} />;
export const MenuLabel = ({ children }: { children: ReactNode }) => <DropdownMenu.Label className="px-2.5 pt-1.5 pb-1 text-sm text-muted">{children}</DropdownMenu.Label>;
export const MenuLine = () => <DropdownMenu.Separator className="my-1.5 h-px bg-line" />;

export function Tip({ label, children, side = "right", off = false }: { label: string; children: ReactNode; side?: "right" | "bottom"; off?: boolean }) {
  if (off) return children;
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content side={side} sideOffset={8} className="pop z-50 rounded-lg bg-ink px-2.5 py-1.5 text-sm font-medium text-page">{label}</Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
