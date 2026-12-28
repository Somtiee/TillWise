import Link from "next/link";
import { type MovementKind, MOVEMENT_LABELS } from "@/app/filters";
import { fullDate } from "@/components/charts/format";
import { OpenEntry } from "@/components/entry/open-entry";
import { DataTable } from "@/components/ui/table";
import type { Money } from "@/core/money";

export interface Movement {
  id: string;
  date: string;
  kind: MovementKind;
  productId: string;
  product: string;
  unit: string;
  change: string;
  after: string;
  reason: string | null;
  reference: string | null;
  saleId: string | null;
  purchaseId: string | null;
  by: string | null;
  reversible: boolean;
  value?: Money;
}

const Source = ({ row, isManager }: { row: Movement; isManager: boolean }) => {
  const href = row.saleId ? `/transactions/sales/${row.saleId}` : row.purchaseId && isManager ? `/transactions/purchases/${row.purchaseId}` : null;
  if (row.reference) return href ? <Link href={href} className="font-medium text-brand hover:underline">{row.reference}</Link> : <span>{row.reference}</span>;
  return null;
};

const Change = ({ row }: { row: Movement }) => <span className={`figures whitespace-nowrap ${row.change.startsWith("-") ? "" : "text-ok"}`}>{row.change.replace("-", "−")} <span className="font-sans text-sm font-normal text-muted">{row.unit}</span></span>;

const Undo = ({ row }: { row: Movement }) =>
  row.reversible && (
    <OpenEntry size="sm" variant="ghost" entry={{ kind: "confirm", command: "reverse_stock_loss", input: { movementId: row.id }, title: `Put back ${row.product}?`, note: `For goods written off by mistake. ${row.change.replace("-", "")} ${row.unit} go back in stock.`, label: "Put back", ask: { field: "reason", label: "Why?", placeholder: "Found in the store room" } }}>Put back</OpenEntry>
  );

/** The stock ledger: what changed, why, and what was left after it. */
export function MovementTable({ rows, product = true, isManager }: { rows: Movement[]; product?: boolean; isManager: boolean }) {
  return (
    <DataTable
      label="Stock history"
      rows={rows}
      columns={[
        { header: "Date", cell: (row) => <span className="whitespace-nowrap">{fullDate(row.date)}</span> },
        ...(product ? [{ header: "Product", cell: (row: Movement) => <Link href={`/inventory/${row.productId}`} className="font-medium hover:text-brand hover:underline">{row.product}</Link> }] : []),
        { header: "What happened", cell: (row) => <><span className="block">{MOVEMENT_LABELS[row.kind]} <Source row={row} isManager={isManager} /></span>{row.reason && <span className="block text-sm text-muted">{row.reason}</span>}</> },
        { header: "By", cell: (row) => <span className="text-muted">{row.by}</span> },
        { header: "Change", align: "right", cell: (row) => <><Change row={row} /><Undo row={row} /></> },
        { header: "Left", align: "right", cell: (row) => row.after },
      ]}
      mobile={(row) => (
        <div className="flex items-start justify-between gap-3">
          <span className="min-w-0">
            <span className="block font-medium">{product ? <Link href={`/inventory/${row.productId}`}>{row.product}</Link> : MOVEMENT_LABELS[row.kind]}</span>
            <span className="block text-sm text-muted">{[product && MOVEMENT_LABELS[row.kind], fullDate(row.date), row.reason].filter(Boolean).join(", ")} <Source row={row} isManager={isManager} /></span>
          </span>
          <span className="shrink-0 text-right"><Change row={row} /><span className="block text-sm text-muted">{row.after} left</span><Undo row={row} /></span>
        </div>
      )}
    />
  );
}
