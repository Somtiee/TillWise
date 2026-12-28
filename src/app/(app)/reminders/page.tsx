import type { Metadata } from "next";
import Link from "next/link";
import { fullDate } from "@/components/charts/format";
import { OpenEntry } from "@/components/entry/open-entry";
import { type AttentionItem, AttentionList } from "@/components/attention";
import { Page } from "@/components/shell/page";
import { Card, PageHeader } from "@/components/ui/card";
import { Chip, Empty } from "@/components/ui/states";
import { runQuery } from "@/core/operations";
import { needsAttention } from "@/modules/attention";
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
  doneOn: string | null;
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
  const [open, completed, attention] = await Promise.all([
    runQuery(ctx, listReminders, { limit: 100 }) as Promise<Reminder[]>,
    runQuery(ctx, listReminders, { show: "done", limit: 20 }) as Promise<Reminder[]>,
    runQuery(ctx, needsAttention, {}) as Promise<AttentionItem[]>,
  ]);
  const overdue = open.filter((r) => r.overdue);
  const upcoming = open.filter((r) => !r.overdue);
  return (
    <Page>
      <PageHeader title="Reminders" note="What your records say needs someone, and the reminders you wrote yourself. TILLWISE contacts nobody for you.">
        <OpenEntry entry={{ kind: "reminder" }} variant="primary" icon="plus">Add reminder</OpenEntry>
      </PageHeader>
      <div className="grid gap-4">
        <Card title="Needs attention" flush order={0}>
          {attention.length === 0 ? <p className="px-4 pb-4 text-muted sm:px-5">Nothing is late or waiting.</p> : <AttentionList items={attention} />}
        </Card>
        {overdue.length > 0 && (
          <Card title={`Overdue reminders (${overdue.length})`} flush order={1}>
            <ReminderList items={overdue} tone="danger" />
          </Card>
        )}
        <Card title={`Your reminders (${upcoming.length})`} flush order={2}>
          {upcoming.length === 0 ? (
            <Empty icon="bell" title="Nothing scheduled" action={<OpenEntry entry={{ kind: "reminder" }}>Add one</OpenEntry>}>Schedule a follow-up to never miss it.</Empty>
          ) : (
            <ReminderList items={upcoming} tone="brand" />
          )}
        </Card>
        {completed.length > 0 && (
          <Card title={"Recently done"} flush order={3}>
            <ReminderList items={completed} tone="ok" />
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
              {r.done ? `Done ${r.doneOn ? fullDate(r.doneOn) : ""}` : <span className={tone === "danger" ? "text-danger" : ""}>{fullDate(r.dueOn)}</span>}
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
