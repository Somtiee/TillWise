"use client";

import Link from "next/link";
import { Icon } from "@/components/icons";
import { Menu, MenuItem, MenuLine } from "@/components/ui/menu";
import { ThemeControl } from "./theme";
import { initials } from "./workspace-switcher";

export interface Profile {
  name: string | null;
  email: string;
  role: string;
}

export function ProfileMenu({ profile }: { profile: Profile }) {
  const name = profile.name ?? profile.email;
  return (
    <Menu
      className="w-72"
      trigger={
        <button type="button" aria-label="Your profile" className="press flex size-10 items-center justify-center rounded-full bg-ink text-sm font-bold text-page pointer-coarse:size-11">
          {initials(name) || <Icon name="user" />}
        </button>
      }
    >
      <div className="px-2.5 pt-2 pb-3">
        <p className="truncate font-semibold">{name}</p>
        <p className="truncate text-sm text-muted">{profile.email}</p>
        <p className="mt-0.5 text-sm text-muted capitalize">{profile.role}</p>
      </div>
      <ThemeControl className="w-full" />
      <MenuLine />
      <MenuItem asChild><Link href="/approvals"><Icon name="approvals" />Approvals</Link></MenuItem>
      <MenuItem asChild><Link href="/settings"><Icon name="settings" />Settings</Link></MenuItem>
    </Menu>
  );
}
