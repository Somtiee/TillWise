import type { IconName } from "@/components/icons";
import type { Ability } from "@/core/permissions";

export const NAV: readonly { href: string; label: string; icon: IconName | "mark"; needs?: Ability }[] = [
  { href: "/", label: "Overview", icon: "overview" },
  { href: "/transactions", label: "Transactions", icon: "transactions" },
  { href: "/finance", label: "Finance", icon: "coin", needs: "see_finances" },
  { href: "/inventory", label: "Inventory", icon: "inventory" },
  { href: "/customers", label: "Customers", icon: "customers" },
  { href: "/suppliers", label: "Suppliers", icon: "suppliers", needs: "manage_suppliers" },
  { href: "/reminders", label: "Reminders", icon: "bell" },
  { href: "/documents", label: "Documents", icon: "documents" },
  { href: "/reports", label: "Reports", icon: "reports" },
  { href: "/copilot", label: "AI Copilot", icon: "mark" },
  { href: "/settings", label: "Settings", icon: "settings" },
];

/** Pages this person may not open are left out of the menu. The server refuses them as well. */
export const navFor = (abilities: readonly Ability[]) => NAV.filter((item) => !item.needs || abilities.includes(item.needs));

export const isCurrent = (href: string, path: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));

/** Pages slide in the direction of travel through the menu, so the motion says where you went. */
export function direction(from: string, to: string): string[] {
  const position = (path: string) => NAV.findIndex((item) => isCurrent(item.href, path));
  return [position(to) >= position(from) ? "go-next" : "go-prev"];
}
