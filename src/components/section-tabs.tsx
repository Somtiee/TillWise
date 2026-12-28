import { SegmentedLinks } from "@/components/ui/segmented";

const tabs = (label: string, items: { key: string; href: string; label: string }[], current: string) => (
  <SegmentedLinks label={label} className="mb-4 w-full sm:w-auto" options={items.map((item) => ({ href: item.href, label: item.label, current: item.key === current }))} />
);

export const InventoryTabs = ({ current }: { current: "products" | "movements" }) =>
  tabs("Inventory", [{ key: "products", href: "/inventory", label: "Products" }, { key: "movements", href: "/inventory/movements", label: "Stock history" }], current);

export const FinanceTabs = ({ current }: { current: "overview" | "expenses" | "accounts" }) =>
  tabs("Finance", [{ key: "overview", href: "/finance", label: "Overview" }, { key: "expenses", href: "/finance/expenses", label: "Expenses" }, { key: "accounts", href: "/finance/accounts", label: "Accounts" }], current);
