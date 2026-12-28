import type { Metadata } from "next";
import { fullDate } from "@/components/charts/format";
import { Papers } from "@/components/documents/papers";
import { OpenEntry } from "@/components/entry/open-entry";
import { type LedgerRow, LedgerTable } from "@/components/ledger-table";
import { FollowUps } from "@/components/timeline";
import { Page } from "@/components/shell/page";
import { initials } from "@/core/text";
import { Back, Facts } from "@/components/ui/facts";
import { Card, PageHeader } from "@/components/ui/card";
import { Chip, Empty } from "@/components/ui/states";
import type { Money } from "@/core/money";
import { runQuery } from "@/core/operations";
import { getCustomer, listCustomerCases } from "@/modules/customers";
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

interface Reminder { id: string; title: string; dueOn: string; overdue: boolean }
interface Case { id: string; kind: "enquiry" | "complaint"; subject: string; details: string | null; status: "open" | "resolved"; resolution: string | null; date: string }

export default async function CustomerProfilePage({ params }: PageProps<"/customers/[id]">) {
  const ctx = await pageCtx();
  const { id } = await params;
  const profile = await readOr404<Profile>(ctx, getCustomer, { customerId: id });
  const [{ rows: entries, total }, reminders, cases] = await Promise.all([
    runQuery(ctx, listTransactions, { customerId: id, pageSize: 25 }) as Promise<{ rows: LedgerRow[]; total: number }>,
    runQuery(ctx, listReminders, { customerId: id }) as Promise<Reminder[]>,
    runQuery(ctx, listCustomerCases, { customerId: id, limit: 20 }) as Promise<Case[]>,
  ]);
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
        <OpenEntry entry={{ kind: "sale", customer: { id: profile.id, name: profile.name } }} icon="plus">Record sale</OpenEntry>
        <OpenEntry entry={{ kind: "customer_case", customer: { id: profile.id, name: profile.name } }} icon="alert">Enquiry or complaint</OpenEntry>
        <OpenEntry entry={{ kind: "edit_customer", customer: { ...profile, tags: profile.tags ?? [] } }} icon="user">Edit</OpenEntry>
        <OpenEntry entry={{ kind: "reminder", prefill: { customerId: profile.id, kind: "follow_up", title: `Follow up with ${profile.name}` } }} icon="bell">
          Reminder
        </OpenEntry>
      </PageHeader>
      <div className="grid items-start gap-4 @4xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="min-w-0 space-y-4">
          <Card title="Profile" order={1}>
            <div className="flex items-start gap-3">
              <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-full bg-brand-soft text-base font-bold text-brand">
                {initials(profile.name)}
              </span>
              <div className="min-w-0 flex-1 space-y-1 text-sm">
                {!profile.contactPerson && !profile.phone && !profile.email && !profile.address && <p className="py-3.5 text-muted">No contact details yet. Add them with Edit.</p>}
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
          <Papers
            ctx={ctx}
            order={3}
            party={{ customerId: profile.id }}
            upload={{ customerId: profile.id }}
            make={(["customer_statement", "customer_balance_statement"] as const).map((kind) => ({ kind, label: kind === "customer_statement" ? "Statement" : "What they owe", params: { customerId: profile.id } }))}
          />
          <FollowUps reminders={reminders} order={3} />
        </div>
        <div className="min-w-0 space-y-4">
        <Card title="Enquiries and complaints" flush order={4}>
          {cases.length === 0 ? (
            <p className="px-4 pb-4 text-sm text-muted sm:px-5">Nothing recorded.</p>
          ) : (
            <ul className="divide-y divide-line">
              {cases.map((entry) => (
                <li key={entry.id} className="flex items-start justify-between gap-3 px-4 py-3 sm:px-5">
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2"><span className="font-medium">{entry.subject}</span><Chip tone={entry.status === "resolved" ? "ok" : entry.kind === "complaint" ? "danger" : "brand"}>{entry.status === "resolved" ? "Resolved" : entry.kind === "complaint" ? "Complaint" : "Enquiry"}</Chip></span>
                    <span className="block text-sm text-muted">{fullDate(entry.date)}{entry.details && `. ${entry.details}`}</span>
                    {entry.resolution && <span className="block text-sm">Done: {entry.resolution}</span>}
                  </span>
                  {entry.status === "open" && <OpenEntry size="sm" entry={{ kind: "confirm", command: "resolve_customer_case", input: { caseId: entry.id }, title: "Resolve this?", note: entry.subject, label: "Mark resolved", ask: { field: "reason", label: "What was done about it?", placeholder: "Replaced both bottles" } }}>Resolve</OpenEntry>}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Activity" flush order={5} action={total > entries.length ? <span className="text-sm text-muted">Latest {entries.length} of {total}</span> : undefined}>
          {entries.length === 0 ? (
            <Empty icon="transactions" title="No activity yet">The sales, payments and returns tied to this customer will appear here.</Empty>
          ) : (
            <LedgerTable rows={entries} />
          )}
        </Card>
        </div>
      </div>
    </Page>
  );
}
