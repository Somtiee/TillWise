import Link from "next/link";
import { Icon, type IconName } from "@/components/icons";

export interface AttentionItem {
  kind: "customer_payment" | "customer_case" | "supplier_bill" | "order_approval" | "delivery" | "quotation";
  title: string;
  note: string;
  href: string;
  late: boolean;
}

const ICONS: Record<AttentionItem["kind"], IconName> = {
  customer_payment: "coin",
  customer_case: "user",
  supplier_bill: "receipt",
  order_approval: "approvals",
  delivery: "truck",
  quotation: "documents",
};

/** What the records say needs someone. Each line opens the record that would settle it. */
export function AttentionList({ items, onOpen }: { items: AttentionItem[]; onOpen?: () => void }) {
  return (
    <ul className="divide-y divide-line">
      {items.map((item) => (
        <li key={`${item.kind}${item.href}${item.note}`}>
          <Link href={item.href} onClick={onOpen} className="flex min-h-14 items-center gap-3 px-4 py-2.5 hover:bg-sunken sm:px-5">
            <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${item.late ? "bg-danger-soft text-danger" : "bg-warn-soft text-warn"}`}><Icon name={ICONS[item.kind]} /></span>
            <span className="min-w-0">
              <span className="block truncate font-medium">{item.title}</span>
              <span className="block text-sm text-muted">{item.note}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
