import type { Metadata } from "next";
import Link from "next/link";
import { fullDate } from "@/components/charts/format";
import { OpenEntry } from "@/components/entry/open-entry";
import { Page } from "@/components/shell/page";
import { initials } from "@/components/shell/workspace-switcher";
import { Back, Facts } from "@/components/ui/facts";
import { Card, PageHeader } from "@/components/ui/card";
import { Chip, Empty } from "@/components/ui/states";
import { DataTable } from "@/components/ui/table";
import type { Money } from "@/core/money";
import { runQuery } from "@/core/operations";
import { getCustomer } from "@/modules/customers";
import { listTransactions } from "@/modules/ledger";
import { listReminders } from "@/modules/reminders";
import { pageCtx } from "../../../page-context";
import { readOr404 } from "../../../page-query";

export const metadata: Metadata = { title: "Customer" };

interface Profile {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  contactPerson: string | null;
  address: string | null;
  category: string | null;
  tags: string[] | null;
  termsDays: number;
  status: "active" | "inactive";
  notes: string | null;
  createdAt: string;
  balance: Money;
  balanceMinor: number;
}

interface Entry {
  id: string;
  type: string;
  title: string;
  occurredOn: string;
  amount: Money;
  flow: string;
  status: string;
}

export default async function CustomerProfilePage({ params }: PageProps<"/customers/[id]">) {
  const ctx = await pageCtx();
  const { id } = await params;
  const profile = await readOr404<Profile>(ctx, getCustomer, { customerId: id });
  const transactions = (await runQuery(ctx, listTransactions, { search: profile.name, page: 1, pageSize: 25 })) as { rows: Entry[]; total: number };
  const reminders = (await runQuery(ctx, listReminders, { openOnly: true, limit: 10 })) as {
    id: string; title: string; dueOn: string; overdue: boolean; kind: string; customer: { id: string } | null;
  }[];
  const theirReminders = reminders.filter((r) => r.customer?.id === id);
  const link = profile.phone?.replace(/[^\d+]/g, "");
  return (
    <Page>
      <Back href="/customers">Customers</Back>
      <PageHeader
        title={profile.name}
        note={profile.category ? `Category: ${profile.category}` : undefined}
      >
        {profile.balance.minor > 0 && (
          <OpenEntry entry={{ kind: "payment", customer: { id: profile.id, name: profile.name, owes: profile.balance.display } }} variant="primary" icon="coin">
            Record payment
          </OpenEntry>
        )}
        <OpenEntry entry={{ kind: "sale" }} icon="plus">Record sale</OpenEntry>
        <OpenEntry entry={{ kind: "edit_customer", customer: { ...profile, tags: profile.tags ?? [] } }} icon="user">Edit</OpenEntry>
        <OpenEntry entry={{ kind: "reminder", prefill: { customerId: profile.id, kind: "follow_up", title: `Follow up with ${profile.name}` } }} icon="bell">
          Reminder
        </OpenEntry>
      </PageHeader>
      <div className="grid gap-4 @5xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="space-y-4">
          <Card title="Profile" order={1}>
            <div className="flex items-start gap-3">
              <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-full bg-brand-soft text-base font-bold text-brand">
                {initials(profile.name)}
              </span>
              <div className="min-w-0 flex-1 space-y-1 text-sm">
                {profile.contactPerson && <p><span className="text-muted">Contact: </span>{profile.contactPerson}</p>}
                {profile.phone && <p><span className="text-muted">Phone: </span><a href={`tel:${link}`} className="hover:text-brand">{profile.phone}</a></p>}
                {profile.email && <p><span className="text-muted">Email: </span><a href={`mailto:${profile.email}`} className="hover:text-brand">{profile.email}</a></p>}
                {profile.address && <p className="whitespace-pre-line"><span className="text-muted">Address: </span>{profile.address}</p>}
                {profile.termsDays > 0 && <p><span className="text-muted">Terms: </span>{profile.termsDays} day{profile.termsDays === 1 ? "" : "s"}</p>}
                {profile.status === "inactive" && <p><Chip tone="warn">Inactive</Chip></p>}
                {profile.tags?.length ? (
                  <p className="flex flex-wrap gap-1 pt-1">
                    {profile.tags.map((tag) => <Chip key={tag} tone="neutral">{tag}</Chip>)}
                  </p>
                ) : null}
              </div>
            </div>
            {profile.notes && <p className="mt-3 border-t border-line pt-3 text-sm text-muted whitespace-pre-line">{profile.notes}</p>}
          </Card>
          <Card title="Balance" order={2}>
            <Facts
              rows={[
                { label: "Outstanding", value: profile.balance.minor > 0 ? profile.balance.display : "—" },
                { label: "In credit", value: profile.balance.minor < 0 ? profile.balance.display.replace("-", "") : "—" },
                { label: "Customer since", value: fullDate(profile.createdAt) },
              ]}
            />
          </Card>
          <Card
            title="Follow-ups"
            action={<OpenEntry size="sm" entry={{ kind: "reminder", prefill: { customerId: profile.id, kind: "follow_up" } }}>+ Add</OpenEntry>}
            order={3}
          >
            {theirReminders.length === 0 ? (
              <p className="text-sm text-muted">Nothing scheduled.</p>
            ) : (
              <ul className="space-y-2">
                {theirReminders.map((reminder) => (
                  <li key={reminder.id} className="flex items-baseline justify-between gap-2 text-sm">
                    <span className="min-w-0 flex-1 truncate">{reminder.title}</span>
                    <span className={reminder.overdue ? "text-danger" : "text-muted"}>{fullDate(reminder.dueOn)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
        <Card title="Recent activity" flush order={4}>
          {transactions.rows.length === 0 ? (
            <Empty icon="transactions" title="No activity yet">The sales, payments and returns tied to this customer will appear here.</Empty>
          ) : (
            <DataTable
              label="Activity"
              rows={transactions.rows}
              columns={[
                { header: "Date", cell: (row) => fullDate(row.occurredOn) },
                { header: "What", grow: true, cell: (row) => <Link href={`/transactions/${row.type === "sale" ? "sales" : row.type === "purchase" ? "purchases" : row.type}/${row.id}`} className="font-medium hover:text-brand hover:underline">{row.title}</Link> },
                { header: "Amount", align: "right", cell: (row) => <span className={row.status === "voided" ? "text-muted line-through" : ""}>{row.amount.display}</span> },
              ]}
              mobile={(row) => (
                <Link href={`/transactions/${row.type === "sale" ? "sales" : row.type === "purchase" ? "purchases" : row.type}/${row.id}`} className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0"><span className="block truncate font-medium">{row.title}</span><span className="block text-sm text-muted">{fullDate(row.occurredOn)}</span></span>
                  <span className={`shrink-0 figures ${row.status === "voided" ? "text-muted line-through" : ""}`}>{row.amount.display}</span>
                </Link>
              )}
            />
          )}
        </Card>
      </div>
    </Page>
  );
}
