import Link from "next/link";
import { fullDate } from "@/components/charts/format";
import { OpenEntry } from "@/components/entry/open-entry";
import { Card } from "@/components/ui/card";
import type { Money } from "@/core/money";

export interface TimelineEvent {
  id: string;
  date: string;
  title: string;
  note: string | null;
  href: string;
  amount: Money | null;
  voided: boolean;
}

export function Timeline({ events, order }: { events: TimelineEvent[]; order?: number }) {
  return (
    <Card title="History" order={order}>
      {events.length === 0 ? (
        <p className="text-sm text-muted">Quotations, orders, deliveries and payments will be listed here.</p>
      ) : (
        <ol className="max-h-[32rem] overflow-y-auto pl-1.5">
          {events.map((event) => (
            <li key={event.id} className="relative border-l border-line pb-4 pl-4 last:border-transparent last:pb-0">
              <span aria-hidden className="absolute top-1.5 -left-[0.3125rem] size-2.5 rounded-full border-2 border-surface bg-brand" />
              <div className="flex items-baseline justify-between gap-3">
                <Link href={event.href} className={`min-w-0 font-medium hover:text-brand hover:underline ${event.voided ? "text-muted line-through" : ""}`}>{event.title}</Link>
                {event.amount && <span className={`shrink-0 text-sm tabular-nums ${event.voided ? "text-muted line-through" : ""}`}>{event.amount.display}</span>}
              </div>
              <p className="text-sm text-muted">{fullDate(event.date)}{event.note && `. ${event.note}`}</p>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

export function FollowUps({ reminders, order }: { reminders: { id: string; title: string; dueOn: string; overdue: boolean }[]; order?: number }) {
  return (
    <Card title="Follow-ups" order={order}>
      {reminders.length === 0 ? (
        <p className="text-sm text-muted">Nothing planned.</p>
      ) : (
        <ul className="space-y-3">
          {reminders.map((reminder) => (
            <li key={reminder.id} className="flex items-center justify-between gap-3">
              <span className="min-w-0">
                <span className="block font-medium break-words">{reminder.title}</span>
                <span className={`block text-sm ${reminder.overdue ? "text-danger" : "text-muted"}`}>{reminder.overdue ? "Overdue since " : ""}{fullDate(reminder.dueOn)}</span>
              </span>
              <OpenEntry size="sm" entry={{ kind: "confirm", command: "complete_reminder", input: { reminderId: reminder.id }, title: "Mark as done?", note: reminder.title, label: "Mark as done" }}>Done</OpenEntry>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
