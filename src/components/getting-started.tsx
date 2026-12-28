import { OpenEntry } from "@/components/entry/open-entry";
import { Card } from "@/components/ui/card";
import { Icon, type IconName } from "@/components/icons";
import Link from "next/link";

interface Status {
  hasProduct: boolean;
  hasSale: boolean;
  hasDocument: boolean;
}

interface Item {
  key: keyof Status;
  label: string;
  hint: string;
  icon: IconName;
  action: { kind: "entry"; entry: { kind: "sale" } | { kind: "expense" } } | { kind: "link"; href: string; text: string };
}

const ITEMS: Item[] = [
  {
    key: "hasProduct",
    label: "Add your first product",
    hint: "Set a name, price and starting stock. You can bulk-upload later.",
    icon: "box",
    action: { kind: "link", href: "/inventory", text: "Add product" },
  },
  {
    key: "hasSale",
    label: "Record a sale",
    hint: "Cash or on credit. Stock drops and your till tape updates.",
    icon: "receipt",
    action: { kind: "entry", entry: { kind: "sale" } },
  },
  {
    key: "hasDocument",
    label: "Upload a document",
    hint: "Invoices, receipts, quotations. The copilot can read them (when Box is connected).",
    icon: "documents",
    action: { kind: "link", href: "/documents", text: "Open documents" },
  },
];

/**
 * Shown on the overview while the business is new. Hides itself once every item is done; the
 * decision is server-side, from the records themselves, so the list is truthful even if the
 * browser cached the page.
 */
export function GettingStarted({ status }: { status: Status }) {
  const remaining = ITEMS.filter((item) => !status[item.key]);
  if (remaining.length === 0) return null;
  return (
    <Card title="Welcome to TILLWISE" order={0} className="bg-brand-soft/50">
      <p className="mb-3 text-sm text-muted">Three things set you up for the rest.</p>
      <ul className="grid gap-2">
        {ITEMS.map((item) => {
          const done = status[item.key];
          return (
            <li
              key={item.key}
              className={`flex items-start gap-3 rounded-control border px-4 py-3 ${
                done ? "border-line bg-raised" : "border-brand/30 bg-raised"
              }`}
            >
              <span
                className={`mt-0.5 flex size-6 items-center justify-center rounded-full ${
                  done ? "bg-good text-on-brand" : "border border-brand text-brand"
                }`}
              >
                {done ? <Icon name="check" className="size-4" /> : <Icon name={item.icon} className="size-4" />}
              </span>
              <span className="flex-1">
                <span className={`block font-semibold ${done ? "text-muted line-through" : ""}`}>{item.label}</span>
                <span className="block text-sm text-muted">{item.hint}</span>
              </span>
              {!done &&
                (item.action.kind === "entry" ? (
                  <OpenEntry entry={item.action.entry} className="shrink-0" />
                ) : (
                  <Link
                    href={item.action.href}
                    className="press shrink-0 rounded-control border border-line bg-raised px-3 py-1.5 text-sm font-semibold hover:border-line-strong"
                  >
                    {item.action.text}
                  </Link>
                ))}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
