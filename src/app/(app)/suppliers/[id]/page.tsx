import type { Metadata } from "next";
import Link from "next/link";
import { fullDate } from "@/components/charts/format";
import { Papers } from "@/components/documents/papers";
import { OpenEntry } from "@/components/entry/open-entry";
import { FollowUps, Timeline, type TimelineEvent } from "@/components/timeline";
import { OrderStatus, QuoteStatus } from "@/components/procurement";
import { Page } from "@/components/shell/page";
import { initials } from "@/core/text";
import { Back, Facts } from "@/components/ui/facts";
import { Card, PageHeader } from "@/components/ui/card";
import { Chip, Empty } from "@/components/ui/states";
import { DataTable } from "@/components/ui/table";
import type { Money } from "@/core/money";
import { runQuery } from "@/core/operations";
import { listOrders } from "@/modules/orders";
import { listQuotations } from "@/modules/quotations";
import { listReminders } from "@/modules/reminders";
import { supplierTimeline } from "@/modules/timeline";
import { getSupplier, listPurchases } from "@/modules/suppliers";
import { managerCtx } from "../../../page-context";
import { readOr404 } from "../../../page-query";

export const metadata: Metadata = { title: "Supplier" };

interface Profile {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  contactPerson: string | null;
  address: string | null;
  category: string | null;
  paymentTerms: string | null;
  status: "active" | "inactive";
  notes: string | null;
  createdAt: string;
  balance: Money;
}

interface Purchase { id: string; number: number; date: string; reference: string | null; total: Money; owed: Money; status: string }
interface Order { id: string; number: number; status: string; orderedOn: string; expectedOn: string | null; total: Money; lineCount: number; percentReceived: number }
interface Quotation { id: string; quotedOn: string; validUntil: string | null; total: Money; status: string; expired: boolean; lineCount: number }
interface Reminder { id: string; title: string; dueOn: string; overdue: boolean }

export default async function SupplierProfilePage({ params }: PageProps<"/suppliers/[id]">) {
  const ctx = await managerCtx();
  const { id } = await params;
  const profile = await readOr404<Profile>(ctx, getSupplier, { supplierId: id });
  const [purchases, orders, quotations, events, reminders] = await Promise.all([
    runQuery(ctx, listPurchases, { supplierId: id, limit: 20 }) as unknown as Promise<Purchase[]>,
    runQuery(ctx, listOrders, { supplierId: id, limit: 20 }) as unknown as Promise<Order[]>,
    runQuery(ctx, listQuotations, { supplierId: id, limit: 10 }) as unknown as Promise<Quotation[]>,
    runQuery(ctx, supplierTimeline, { supplierId: id, limit: 30 }) as Promise<TimelineEvent[]>,
    runQuery(ctx, listReminders, { supplierId: id }) as Promise<Reminder[]>,
  ]);
  const link = profile.phone?.replace(/[^\d+]/g, "");
  return (
    <Page>
      <Back href="/suppliers">Suppliers</Back>
      <PageHeader title={profile.name} note={profile.category ? `Category: ${profile.category}` : undefined}>
        {profile.balance.minor > 0 && (
          <OpenEntry entry={{ kind: "pay_supplier", supplier: { id: profile.id, name: profile.name, owed: profile.balance.display } }} variant="primary" icon="coin">Pay</OpenEntry>
        )}
        <OpenEntry entry={{ kind: "order", supplier: { id: profile.id, name: profile.name } }} icon="briefcase">New order</OpenEntry>
        <OpenEntry entry={{ kind: "quotation", supplier: { id: profile.id, name: profile.name } }} icon="documents">Save quotation</OpenEntry>
        <OpenEntry entry={{ kind: "edit_supplier", supplier: profile }} icon="user">Edit</OpenEntry>
        <OpenEntry entry={{ kind: "reminder", prefill: { supplierId: profile.id, kind: "follow_up", title: `Follow up with ${profile.name}` } }} icon="bell">Reminder</OpenEntry>
      </PageHeader>
      <div className="grid items-start gap-4 @4xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <div className="min-w-0 space-y-4">
          <Card title="Profile" order={1}>
            <div className="flex items-start gap-3">
              <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-full bg-brand-soft text-base font-bold text-brand">{initials(profile.name)}</span>
              <div className="min-w-0 flex-1 space-y-1 text-sm">
                {!profile.contactPerson && !profile.phone && !profile.email && !profile.address && <p className="py-3.5 text-muted">No contact details yet. Add them with Edit.</p>}
                {profile.contactPerson && <p><span className="text-muted">Contact: </span>{profile.contactPerson}</p>}
                {profile.phone && <p><span className="text-muted">Phone: </span><a href={`tel:${link}`} className="hover:text-brand">{profile.phone}</a></p>}
                {profile.email && <p><span className="text-muted">Email: </span><a href={`mailto:${profile.email}`} className="hover:text-brand">{profile.email}</a></p>}
                {profile.address && <p className="whitespace-pre-line"><span className="text-muted">Address: </span>{profile.address}</p>}
                {profile.paymentTerms && <p><span className="text-muted">Terms: </span>{profile.paymentTerms}</p>}
                {profile.status === "inactive" && <p><Chip tone="warn">Inactive</Chip></p>}
              </div>
            </div>
            {profile.notes && <p className="mt-3 border-t border-line pt-3 text-sm text-muted whitespace-pre-line">{profile.notes}</p>}
          </Card>
          <Card title="Balance" order={2}>
            <Facts
              rows={[
                { label: "Owed to them", value: profile.balance.minor > 0 ? profile.balance.display : "—" },
                { label: "Paid in advance", value: profile.balance.minor < 0 ? profile.balance.display.replace("-", "") : "—" },
                { label: "Supplying since", value: fullDate(profile.createdAt) },
              ]}
            />
          </Card>
          <Papers ctx={ctx} order={3} party={{ supplierId: profile.id }} upload={{ supplierId: profile.id, category: "supplier_invoice" }} make={[{ kind: "supplier_statement", label: "Statement", params: { supplierId: profile.id } }]} />
          <FollowUps reminders={reminders} order={3} />
          <Timeline events={events} order={4} />
        </div>
        <div className="min-w-0 space-y-4">
          <Card title="Purchase orders" flush order={3} action={<OpenEntry size="sm" entry={{ kind: "order", supplier: { id: profile.id, name: profile.name } }}>+ New</OpenEntry>}>
            {orders.length === 0 ? (
              <div className="p-5"><p className="text-sm text-muted">No orders yet with this supplier.</p></div>
            ) : (
              <ul className="divide-y divide-line">
                {orders.map((order) => (
                  <li key={order.id} className="px-4 py-3 sm:px-5">
                    <Link href={`/suppliers/orders/${order.id}`} className="flex items-baseline justify-between gap-2 font-medium hover:text-brand hover:underline">
                      <span>PO #{order.number}</span>
                      <span className="figures">{order.total.display}</span>
                    </Link>
                    <div className="mt-1 flex items-baseline justify-between gap-2 text-sm text-muted">
                      <span>Ordered {fullDate(order.orderedOn)}</span>
                      <OrderStatus status={order.status} percent={order.percentReceived} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="Deliveries received" flush order={4}>
            {purchases.length === 0 ? (
              <div className="p-5"><p className="text-sm text-muted">Nothing received yet from this supplier.</p></div>
            ) : (
              <DataTable
                label="Deliveries"
                rows={purchases}
                columns={[
                  { header: "Delivery", cell: (row) => <Link href={`/transactions/purchases/${row.id}`} className="font-medium hover:text-brand hover:underline">Delivery {row.number}{row.reference ? `, ${row.reference}` : ""}</Link> },
                  { header: "Date", cell: (row) => fullDate(row.date) },
                  { header: "Status", cell: (row) => row.status === "voided" ? <Chip tone="danger">Voided</Chip> : row.owed.minor > 0 ? <Chip tone="warn">{row.owed.display} owed</Chip> : <Chip tone="ok" icon="check">Paid</Chip> },
                  { header: "Total", align: "right", cell: (row) => <span className={row.status === "voided" ? "text-muted line-through" : "font-semibold"}>{row.total.display}</span> },
                ]}
                mobile={(row) => (
                  <Link href={`/transactions/purchases/${row.id}`} className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0"><span className="block truncate font-medium">Delivery {row.number}</span><span className="block text-sm text-muted">{fullDate(row.date)}</span></span>
                    <span className="shrink-0 text-right"><span className="figures block">{row.total.display}</span><span className="text-xs text-muted">{row.owed.minor > 0 ? `${row.owed.display} owed` : "Paid"}</span></span>
                  </Link>
                )}
              />
            )}
          </Card>
          <Card title="Quotations" flush order={5} action={<OpenEntry size="sm" entry={{ kind: "quotation", supplier: { id: profile.id, name: profile.name } }}>+ Save</OpenEntry>}>
            {quotations.length === 0 ? (
              <div className="p-5"><p className="text-sm text-muted">No quotations from this supplier.</p></div>
            ) : (
              <ul className="divide-y divide-line">
                {quotations.map((quote) => (
                  <li key={quote.id} className="flex items-baseline justify-between gap-3 px-4 py-3 sm:px-5">
                    <span className="min-w-0">
                      <Link href={`/suppliers/quotations/${quote.id}`} className="block truncate font-medium hover:text-brand hover:underline">{quote.lineCount} item{quote.lineCount === 1 ? "" : "s"}</Link>
                      <span className="block text-sm text-muted">Quoted {fullDate(quote.quotedOn)}{quote.validUntil ? `, valid until ${fullDate(quote.validUntil)}` : ""}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="figures block">{quote.total.display}</span>
                      <QuoteStatus status={quote.status} expired={quote.expired} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </Page>
  );
}
