import Link from "next/link";
import type { ReactNode } from "react";
import { fullDate } from "@/components/charts/format";
import { Card } from "@/components/ui/card";
import { Chip, Empty } from "@/components/ui/states";
import { DataTable } from "@/components/ui/table";
import type { Money } from "@/core/money";

const ORDER = {
  draft: ["neutral", "Draft"],
  approved: ["brand", "Approved"],
  sent: ["brand", "Sent"],
  partial: ["warn", "Part received"],
  received: ["ok", "Received"],
  closed: ["neutral", "Closed"],
  voided: ["danger", "Cancelled"],
} as const;

export function OrderStatus({ status, percent }: { status: string; percent?: number }) {
  const [tone, label] = ORDER[status as keyof typeof ORDER] ?? ORDER.draft;
  return <Chip tone={tone}>{status === "partial" && percent !== undefined ? `${percent}% received` : label}</Chip>;
}

export function QuoteStatus({ status, expired = false }: { status: string; expired?: boolean }) {
  if (status === "accepted") return <Chip tone="ok">Accepted</Chip>;
  if (status === "declined") return <Chip tone="danger">Declined</Chip>;
  if (status === "expired" || expired) return <Chip>Expired</Chip>;
  return <Chip tone="brand">Open</Chip>;
}

export interface Aged<Row> {
  total: Money;
  overdue: Money;
  buckets: { bucket: string; total: Money }[];
  rows: (Row & AgedRow)[];
}
interface AgedRow {
  date: string;
  dueOn: string;
  daysLate: number;
  bucket: string;
  owed: Money;
}

const BUCKETS: Record<string, [string, "ok" | "brand" | "warn" | "danger"]> = {
  current: ["Not late", "ok"],
  "1-30": ["1 to 30 days late", "brand"],
  "31-60": ["31 to 60 days late", "warn"],
  "61-90": ["61 to 90 days late", "warn"],
  "over-90": ["Over 90 days late", "danger"],
};

const Late = ({ row }: { row: AgedRow }) => <Chip tone={BUCKETS[row.bucket]![1]}>{row.daysLate ? `${row.daysLate} day${row.daysLate === 1 ? "" : "s"} late` : "Not late"}</Chip>;

/** What is owed, by how late it is. The same page for customers who owe and suppliers who are owed. */
export function AgedDebts<Row extends object>({ data, title, empty, party, record, action }: {
  data: Aged<Row>;
  title: string;
  empty: string;
  party: (row: Row & AgedRow) => { header: string; name: string; href: string };
  record: (row: Row & AgedRow) => { header: string; label: string; href: string; id: string };
  action: (row: Row & AgedRow) => ReactNode;
}) {
  const rows = data.rows.map((row) => ({ ...row, id: record(row).id }));
  const first = data.rows[0];
  return (
    <div className="grid gap-4">
      <Card title="Total owed" action={<span className="figures text-xl">{data.total.display}</span>} order={1}>
        <dl className="grid grid-cols-2 gap-2 @2xl:grid-cols-5">
          {data.buckets.map(({ bucket, total }) => (
            <div key={bucket} className="min-w-0 rounded-control border border-line p-3">
              <dt className="text-xs text-muted">{BUCKETS[bucket]![0]}</dt>
              <dd className={`figures mt-1 break-words ${total.minor ? "" : "text-muted"}`}>{total.display}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <Card title={title} flush order={2}>
        {!first ? (
          <Empty icon="check" title="Nothing is owed">{empty}</Empty>
        ) : (
          <DataTable
            label={title}
            rows={rows}
            columns={[
              { header: party(first).header, grow: true, cell: (row) => <Link href={party(row).href} className="block truncate font-medium hover:text-brand hover:underline">{party(row).name}</Link> },
              { header: record(first).header, cell: (row) => <Link href={record(row).href} className="whitespace-nowrap hover:text-brand hover:underline">{record(row).label}</Link> },
              { header: "Due", cell: (row) => <span className="whitespace-nowrap">{fullDate(row.dueOn)}</span> },
              { header: "Late", cell: (row) => <Late row={row} /> },
              { header: "Owed", align: "right", cell: (row) => <span className="font-semibold whitespace-nowrap">{row.owed.display}</span> },
              { header: "Action", align: "right", cell: action },
            ]}
            mobile={(row) => (
              <div className="space-y-2">
                <div className="flex items-baseline justify-between gap-3">
                  <Link href={party(row).href} className="min-w-0 truncate font-medium hover:text-brand">{party(row).name}</Link>
                  <span className="figures shrink-0">{row.owed.display}</span>
                </div>
                <p className="text-sm text-muted"><Link href={record(row).href} className="hover:text-brand">{record(row).label}</Link>, due {fullDate(row.dueOn)}</p>
                <div className="flex items-center justify-between gap-2"><Late row={row} />{action(row)}</div>
              </div>
            )}
          />
        )}
      </Card>
    </div>
  );
}
