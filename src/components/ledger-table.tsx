import Link from "next/link";
import { ENTRY_LABELS } from "@/app/filters";
import { fullDate } from "@/components/charts/format";
import { Icon, type IconName } from "@/components/icons";
import { Chip } from "@/components/ui/states";
import type { Money } from "@/core/money";
import { sentence } from "@/core/text";
import type { EntryType } from "@/modules/ledger";
import { DataTable } from "@/components/ui/table";

export interface LedgerRow {
  type: EntryType;
  id: string;
  title: string;
  date: string;
  party: string | null;
  detail: string | null;
  reference: string | null;
  amount: Money;
  flow: "in" | "out" | "none";
  methods: string[];
  account: string | null;
  status: "recorded" | "owing" | "voided";
  owed: Money;
}

export const entryHref = ({ type, id }: Pick<LedgerRow, "type" | "id">) =>
  type === "sale" ? `/transactions/sales/${id}` : type === "purchase" ? `/transactions/purchases/${id}` : type === "stock_loss" ? "/inventory/movements?kind=damage" : `/transactions/${type}/${id}`;

const ICONS: Record<EntryType, IconName> = {
  sale: "transactions",
  payment: "in",
  return: "retry",
  refund: "out",
  expense: "out",
  purchase: "truck",
  supplier_payment: "out",
  transfer: "switch",
  stock_loss: "box",
};

const EntryIcon = ({ row }: { row: LedgerRow }) => (
  <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${row.flow === "out" ? "bg-slip text-ink" : row.flow === "in" ? "bg-brand-soft text-brand" : "bg-sunken text-muted"}`}><Icon name={ICONS[row.type]} className="size-[1.15rem]" /></span>
);

/** A sign only where money moved. A sale on its own is not money received. */
const Amount = ({ row }: { row: LedgerRow }) => (
  <span className={row.status === "voided" ? "text-muted line-through" : "figures"}>
    {row.flow === "in" ? "+" : row.flow === "out" ? "−" : ""}{row.amount.display}
  </span>
);

const Status = ({ row }: { row: LedgerRow }) =>
  row.status === "voided" ? <Chip tone="danger">Voided</Chip> : row.status === "owing" ? <Chip tone="warn">{row.owed.display} owing</Chip> : null;

const about = (row: LedgerRow) => [row.party, row.detail].filter(Boolean).join(", ");

export function LedgerTable({ rows }: { rows: LedgerRow[] }) {
  return (
    <DataTable
      label="Transactions"
      rows={rows}
      columns={[
        { header: "Date", cell: (row) => <span className="whitespace-nowrap">{fullDate(row.date)}</span> },
        {
          header: "Entry",
          grow: true,
          cell: (row) => (
            <Link href={entryHref(row)} className="group flex items-center gap-3">
              <EntryIcon row={row} />
              <span className="min-w-0">
                <span className="block truncate font-medium group-hover:text-brand group-hover:underline">{row.title}</span>
                <span className="block truncate text-sm text-muted">{about(row) || ENTRY_LABELS[row.type]}</span>
              </span>
            </Link>
          ),
        },
        { header: "Paid by", cell: (row) => <span className="whitespace-nowrap text-muted">{row.account ?? row.methods.map(sentence).join(", ")}</span> },
        { header: "Amount", align: "right", cell: (row) => <span className="flex flex-col items-end whitespace-nowrap"><Amount row={row} /><Status row={row} /></span> },
      ]}
      mobile={(row) => (
        <Link href={entryHref(row)} className="flex items-center gap-3">
          <EntryIcon row={row} />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{row.title}</span>
            <span className="block truncate text-sm text-muted">{[fullDate(row.date), about(row)].filter(Boolean).join(", ")}</span>
          </span>
          <span className="shrink-0 text-right"><span className="block"><Amount row={row} /></span><Status row={row} /></span>
        </Link>
      )}
    />
  );
}
