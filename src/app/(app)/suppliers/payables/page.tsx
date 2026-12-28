import type { Metadata } from "next";
import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { fullDate } from "@/components/charts/format";
import { OpenEntry } from "@/components/entry/open-entry";
import { Page } from "@/components/shell/page";
import { SupplierTabs } from "@/components/section-tabs";
import { Card, PageHeader } from "@/components/ui/card";
import { Chip, Empty } from "@/components/ui/states";
import { DataTable } from "@/components/ui/table";
import { purchaseAgeing, suppliers } from "@/db/schema";
import { withTenant } from "@/db/tenant";
import { money } from "@/core/money";
import { managerCtx } from "../../../page-context";

export const metadata: Metadata = { title: "Payables" };

const BUCKETS: Record<string, string> = {
  current: "Current",
  "1-30": "1–30 days",
  "31-60": "31–60 days",
  "61-90": "61–90 days",
  "over-90": "Over 90 days",
};
const TONE: Record<string, "ok" | "brand" | "warn" | "danger"> = {
  current: "ok", "1-30": "brand", "31-60": "warn", "61-90": "warn", "over-90": "danger",
};

export default async function PayablesPage() {
  const ctx = await managerCtx();
  const rows = await withTenant({ businessId: ctx.business.id, userId: ctx.userId }, async (tx) =>
    tx
      .select({
        purchaseId: purchaseAgeing.purchaseId,
        number: purchaseAgeing.number,
        receivedOn: purchaseAgeing.receivedOn,
        orderedOn: purchaseAgeing.orderedOn,
        supplierId: purchaseAgeing.supplierId,
        supplierName: suppliers.name,
        outstandingMinor: purchaseAgeing.outstandingMinor,
        daysOld: purchaseAgeing.daysOld,
        bucket: purchaseAgeing.bucket,
      })
      .from(purchaseAgeing)
      .innerJoin(suppliers, eq(suppliers.id, purchaseAgeing.supplierId))
      .orderBy(desc(purchaseAgeing.daysOld)),
  );
  const cash = (minor: number) => money(minor, ctx.business.currency);
  const byBucket = new Map<string, number>();
  for (const row of rows) byBucket.set(row.bucket, (byBucket.get(row.bucket) ?? 0) + row.outstandingMinor);
  const totalMinor = rows.reduce((s, r) => s + r.outstandingMinor, 0);

  return (
    <Page>
      <PageHeader title="What we owe suppliers" note="Bills from deliveries that have arrived and are not fully paid." />
      <SupplierTabs current="payables" />
      <div className="grid gap-4">
        <Card title={`Outstanding, ${cash(totalMinor).display}`} order={1}>
          <div className="grid grid-cols-5 gap-2">
            {Object.keys(BUCKETS).map((bucket) => (
              <div key={bucket} className="rounded-control border border-line p-3 text-center">
                <p className="text-xs text-muted">{BUCKETS[bucket]}</p>
                <p className="mt-1 text-lg font-semibold tabular-nums">{cash(byBucket.get(bucket) ?? 0).display}</p>
              </div>
            ))}
          </div>
        </Card>
        <Card title="Open bills" flush order={2}>
          {rows.length === 0 ? (
            <Empty icon="check" title="All settled">Nothing is owed right now.</Empty>
          ) : (
            <DataTable
              label="Open bills"
              rows={rows.map((row) => ({ ...row, id: row.purchaseId }))}
              columns={[
                { header: "Supplier", grow: true, cell: (row) => <Link href={`/suppliers/${row.supplierId}`} className="font-medium hover:text-brand hover:underline">{row.supplierName}</Link> },
                { header: "Delivery", cell: (row) => <Link href={`/transactions/purchases/${row.purchaseId}`} className="hover:text-brand hover:underline">#{row.number}</Link> },
                { header: "Date", cell: (row) => fullDate(row.receivedOn ?? row.orderedOn) },
                { header: "Age", cell: (row) => <Chip tone={TONE[row.bucket]!}>{row.daysOld} day{row.daysOld === 1 ? "" : "s"}</Chip> },
                { header: "Outstanding", align: "right", cell: (row) => <span className="font-semibold tabular-nums">{cash(row.outstandingMinor).display}</span> },
                { header: "", align: "right", cell: (row) => <OpenEntry size="sm" entry={{ kind: "pay_supplier", supplier: { id: row.supplierId, name: row.supplierName, owed: cash(row.outstandingMinor).display } }}>Pay</OpenEntry> },
              ]}
              mobile={(row) => (
                <div className="space-y-1">
                  <Link href={`/suppliers/${row.supplierId}`} className="block truncate font-medium hover:text-brand hover:underline">{row.supplierName}</Link>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="text-muted">Delivery #{row.number} · {fullDate(row.receivedOn ?? row.orderedOn)}</span>
                    <span className="figures font-semibold">{cash(row.outstandingMinor).display}</span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <Chip tone={TONE[row.bucket]!}>{row.daysOld} day{row.daysOld === 1 ? "" : "s"}</Chip>
                    <OpenEntry size="sm" entry={{ kind: "pay_supplier", supplier: { id: row.supplierId, name: row.supplierName, owed: cash(row.outstandingMinor).display } }}>Pay</OpenEntry>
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
