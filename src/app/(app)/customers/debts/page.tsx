import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq } from "drizzle-orm";
import { fullDate } from "@/components/charts/format";
import { OpenEntry } from "@/components/entry/open-entry";
import { Page } from "@/components/shell/page";
import { CustomerTabs } from "@/components/section-tabs";
import { Card, PageHeader } from "@/components/ui/card";
import { Chip, Empty } from "@/components/ui/states";
import { DataTable } from "@/components/ui/table";
import { customers, saleAgeing } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import { money } from "@/core/money";
import { managerCtx } from "../../../page-context";

export const metadata: Metadata = { title: "Customer debts" };

interface Row {
  saleId: string;
  number: number;
  occurredOn: string;
  customerId: string;
  customerName: string;
  outstandingMinor: number;
  daysOld: number;
  bucket: string;
}

const BUCKET_LABELS: Record<string, string> = {
  current: "Current",
  "1-30": "1–30 days",
  "31-60": "31–60 days",
  "61-90": "61–90 days",
  "over-90": "Over 90 days",
};

const BUCKET_TONE: Record<string, "ok" | "brand" | "warn" | "danger"> = {
  current: "ok",
  "1-30": "brand",
  "31-60": "warn",
  "61-90": "warn",
  "over-90": "danger",
};

export default async function DebtsPage() {
  const ctx = await managerCtx();
  const rows = await withTenant({ businessId: ctx.business.id, userId: ctx.userId }, async (tx) =>
    tx
      .select({
        saleId: saleAgeing.saleId,
        number: saleAgeing.number,
        occurredOn: saleAgeing.occurredOn,
        customerId: saleAgeing.customerId,
        customerName: customers.name,
        outstandingMinor: saleAgeing.outstandingMinor,
        daysOld: saleAgeing.daysOld,
        bucket: saleAgeing.bucket,
      })
      .from(saleAgeing)
      .innerJoin(customers, eq(customers.id, saleAgeing.customerId))
      .orderBy(desc(saleAgeing.daysOld)),
  );

  const byBucket = new Map<string, number>();
  for (const row of rows) {
    byBucket.set(row.bucket, (byBucket.get(row.bucket) ?? 0) + row.outstandingMinor);
  }
  const buckets = Object.keys(BUCKET_LABELS);
  const totalMinor = rows.reduce((sum, row) => sum + row.outstandingMinor, 0);
  const cash = (minor: number) => money(minor, ctx.business.currency);

  return (
    <Page>
      <PageHeader title="Customer debts" note="What each customer still owes, grouped by how old the debt is." />
      <CustomerTabs current="debts" />
      <div className="grid gap-4">
        <Card title={`Outstanding, ${cash(totalMinor).display}`} order={1}>
          <div className="grid grid-cols-5 gap-2">
            {buckets.map((bucket) => (
              <div key={bucket} className="rounded-control border border-line p-3 text-center">
                <p className="text-xs text-muted">{BUCKET_LABELS[bucket]}</p>
                <p className="mt-1 text-lg font-semibold tabular-nums">{cash(byBucket.get(bucket) ?? 0).display}</p>
              </div>
            ))}
          </div>
        </Card>
        <Card title="Open sales" flush order={2}>
          {rows.length === 0 ? (
            <Empty icon="check" title="Nothing is owed">All sales are settled.</Empty>
          ) : (
            <DataTable
              label="Open sales"
              rows={rows.map((row): Row & { id: string } => ({ ...row, id: row.saleId }))}
              columns={[
                { header: "Customer", grow: true, cell: (row) => <Link href={`/customers/${row.customerId}`} className="font-medium hover:text-brand hover:underline">{row.customerName}</Link> },
                { header: "Sale", cell: (row) => <Link href={`/transactions/sales/${row.saleId}`} className="hover:text-brand hover:underline">#{row.number}</Link> },
                { header: "Date", cell: (row) => fullDate(row.occurredOn) },
                { header: "Age", cell: (row) => <Chip tone={BUCKET_TONE[row.bucket]!}>{row.daysOld === 0 ? "today" : `${row.daysOld} day${row.daysOld === 1 ? "" : "s"}`}</Chip> },
                { header: "Outstanding", align: "right", cell: (row) => <span className="font-semibold tabular-nums">{cash(row.outstandingMinor).display}</span> },
                { header: "", align: "right", cell: (row) => <OpenEntry size="sm" entry={{ kind: "sale_payment", sale: { id: row.saleId, number: row.number, owed: cash(row.outstandingMinor).display } }}>Record payment</OpenEntry> },
              ]}
              mobile={(row) => (
                <div className="space-y-1">
                  <Link href={`/customers/${row.customerId}`} className="block truncate font-medium hover:text-brand hover:underline">{row.customerName}</Link>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="text-muted">Sale #{row.number} · {fullDate(row.occurredOn)}</span>
                    <span className="figures font-semibold">{cash(row.outstandingMinor).display}</span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <Chip tone={BUCKET_TONE[row.bucket]!}>{row.daysOld} day{row.daysOld === 1 ? "" : "s"}</Chip>
                    <OpenEntry size="sm" entry={{ kind: "sale_payment", sale: { id: row.saleId, number: row.number, owed: cash(row.outstandingMinor).display } }}>Record payment</OpenEntry>
                  </div>
                </div>
              )}
            />
          )}
        </Card>
      </div>
    </Page>
  );
}
