import { Icon } from "@/components/icons";

interface Row {
  id: string;
  at: string | Date;
  what: string;
  about: string | null;
  by: string;
  approvedBy: string | null;
  copilot: boolean;
}

export function ActivityList({ rows }: { rows: Row[] }) {
  return (
    <ul className="divide-y divide-line">
      {rows.map((row) => (
        <li key={row.id} className="flex items-start gap-3 px-4 py-3 text-sm sm:px-5">
          <span className="mt-1 flex size-7 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand"><Icon name={row.copilot ? "approvals" : "clock"} className="size-3.5" /></span>
          <span className="min-w-0 flex-1">
            <span className="block font-medium">{row.what}</span>
            {row.about && <span className="block text-xs text-muted">{row.about}</span>}
            <span className="block text-xs text-muted">
              {new Date(row.at).toLocaleString()} · {row.by}
              {row.approvedBy && row.approvedBy !== row.by && <> · approved by {row.approvedBy}</>}
              {row.copilot && <> · via copilot</>}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}
