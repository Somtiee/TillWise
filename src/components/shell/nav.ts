import type { IconName } from "@/components/icons";

export const NAV: readonly { href: string; label: string; icon: IconName | "mark"; manager?: boolean }[] = [
  { href: "/", label: "Overview", icon: "overview" },
  { href: "/transactions", label: "Transactions", icon: "transactions" },
  { href: "/finance", label: "Finance", icon: "coin", manager: true },
  { href: "/inventory", label: "Inventory", icon: "inventory" },
  { href: "/customers", label: "Customers", icon: "customers" },
  { href: "/suppliers", label: "Suppliers", icon: "suppliers", manager: true },
  { href: "/reminders", label: "Reminders", icon: "bell" },
  { href: "/documents", label: "Documents", icon: "documents" },
  { href: "/reports", label: "Reports", icon: "reports" },
  { href: "/copilot", label: "AI Copilot", icon: "mark" },
  { href: "/settings", label: "Settings", icon: "settings" },
];

/** Pages with money figures or supplier terms are left out of the menu for staff. The server refuses them as well. */
export const navFor = (isManager: boolean) => NAV.filter((item) => isManager || !item.manager);

export const isCurrent = (href: string, path: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));

/** Pages slide in the direction of travel through the menu, so the motion says where you went. */
export function direction(from: string, to: string): string[] {
  const position = (path: string) => NAV.findIndex((item) => isCurrent(item.href, path));
  return [position(to) >= position(from) ? "go-next" : "go-prev"];
}
