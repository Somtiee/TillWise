import type { CSSProperties, ReactNode } from "react";

export interface Column<Row> {
  header: string;
  cell: (row: Row) => ReactNode;
  align?: "right";
  /** Takes the room the other columns leave, and shortens its own text to fit. */
  grow?: boolean;
}

/**
 * A table on larger screens and a list on phones. The phone layout is written per table through `mobile`,
 * because a squeezed table hides the one figure people came for.
 */
export function DataTable<Row extends { id: string }>({ label, rows, columns, mobile }: {
  label: string;
  rows: readonly Row[];
  columns: readonly Column<Row>[];
  mobile: (row: Row) => ReactNode;
}) {
  const order = (index: number) => ({ "--i": Math.min(index, 12) * 0.6 }) as CSSProperties;
  return (
    <>
      <ul aria-label={label} className="divide-y divide-line @2xl:hidden">
        {rows.map((row, index) => <li key={row.id} style={order(index)} className="rise px-4 py-3.5">{mobile(row)}</li>)}
      </ul>
      <table aria-label={label} className="hidden w-full @2xl:table">
        <thead>
          <tr className="border-b border-line text-left text-sm text-muted">
            {columns.map((column) => (
              <th key={column.header} scope="col" className={`px-3 py-2.5 font-medium first:pl-5 last:pr-5 ${column.align === "right" ? "text-right" : ""}`}>{column.header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={row.id} style={order(index)} className="rise border-b border-line transition-colors last:border-0 hover:bg-page">
              {columns.map((column) => (
                <td key={column.header} className={`px-3 py-3 first:pl-5 last:pr-5 ${column.align === "right" ? "text-right tabular-nums" : ""} ${column.grow ? "w-full max-w-0" : ""}`}>{column.cell(row)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
