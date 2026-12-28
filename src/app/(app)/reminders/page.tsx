import type { Metadata } from "next";
import Link from "next/link";
import { fullDate } from "@/components/charts/format";
import { OpenEntry } from "@/components/entry/open-entry";
import { Page } from "@/components/shell/page";
import { Card, PageHeader } from "@/components/ui/card";
import { Chip, Empty } from "@/components/ui/states";
import { runQuery } from "@/core/operations";
import { listReminders } from "@/modules/reminders";
import { pageCtx } from "../../page-context";

export const metadata: Metadata = { title: "Reminders" };

interface Reminder {
  id: string;
  kind: string;
  title: string;
  note: string | null;
  dueOn: string;
  overdue: boolean;
  daysUntil: number;
  customer: { id: string; name: string } | null;
  supplier: { id: string; name: string } | null;
  saleId: string | null;
  purchaseId: string | null;
  orderId: string | null;
  done: boolean;
  doneAt: string | null;
}

const KIND_LABELS: Record<string, string> = {
  follow_up: "Follow-up",
  overdue_receivable: "Overdue customer",
  supplier_payable: "Supplier bill",
  delivery: "Delivery",
  approval: "Approval",
  generic: "General",
};

export default async function RemindersPage() {
  const ctx = await pageCtx();
  const open = (await runQuery(ctx, listReminders, { openOnly: true, limit: 100 })) as Reminder[];
  const done = (await runQuery(ctx, listReminders, { openOnly: false, limit: 50 })) as Reminder[];
  const completed = done.filter((r) => r.done);
  const overdue = open.filter((r) => r.overdue);
  const upcoming = open.filter((r) => !r.overdue);
  return (
    <Page>
      <PageHeader title="Reminders" note="Follow-ups and dates to keep in mind.">
        <OpenEntry entry={{ kind: "reminder" }} variant="primary" icon="plus">Add reminder</OpenEntry>
      </PageHeader>
      <div className="grid gap-4">
        {overdue.length > 0 && (
          <Card title={`Overdue (${overdue.length})`} flush order={1}>
            <ReminderList items={overdue} tone="danger" />
          </Card>
        )}
        <Card title={`Coming up (${upcoming.length})`} flush order={2}>
          {upcoming.length === 0 ? (
            <Empty icon="bell" title="Nothing scheduled" action={<OpenEntry entry={{ kind: "reminder" }}>Add one</OpenEntry>}>Schedule a follow-up to never miss it.</Empty>
          ) : (
            <ReminderList items={upcoming} tone="brand" />
          )}
        </Card>
        {completed.length > 0 && (
          <Card title={`Done (${completed.length})`} flush order={3}>
            <ReminderList items={completed.slice(0, 20)} tone="ok" />
          </Card>
        )}
      </div>
    </Page>
  );
}

function ReminderList({ items, tone }: { items: Reminder[]; tone: "brand" | "warn" | "danger" | "ok" }) {
  return (
    <ul className="divide-y divide-line">
      {items.map((r) => (
        <li key={r.id} className="flex items-start justify-between gap-3 px-4 py-3 sm:px-5">
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-2">
              <span className="font-medium">{r.title}</span>
              <Chip tone="neutral">{KIND_LABELS[r.kind] ?? "General"}</Chip>
            </span>
            <span className="mt-0.5 block text-sm text-muted">
              {r.customer && <Link href={`/customers/${r.customer.id}`} className="hover:text-brand">{r.customer.name}</Link>}
              {r.supplier && <Link href={`/suppliers/${r.supplier.id}`} className="hover:text-brand">{r.supplier.name}</Link>}
              {(r.customer || r.supplier) && " · "}
              {r.done ? `Done ${r.doneAt ? fullDate(r.doneAt.split("T")[0]!) : ""}` : <span className={tone === "danger" ? "text-danger" : ""}>{fullDate(r.dueOn)}</span>}
            </span>
            {r.note && <span className="mt-1 block text-sm text-muted whitespace-pre-line">{r.note}</span>}
          </span>
          {!r.done && (
            <span className="shrink-0">
              <OpenEntry size="sm" entry={{ kind: "confirm", command: "complete_reminder", input: { reminderId: r.id }, title: "Mark done?", note: r.title, label: "Mark done" }}>Done</OpenEntry>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
