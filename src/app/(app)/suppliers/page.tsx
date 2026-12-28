import type { Metadata } from "next";
import { Page } from "@/components/shell/page";
import { PageHeader } from "@/components/ui/card";
import { Chip, SampleFrame } from "@/components/ui/states";
import { DataTable } from "@/components/ui/table";
import { sampleSuppliers } from "@/sample/data";

export const metadata: Metadata = { title: "Suppliers" };

export default function SuppliersPage() {
  return (
    <Page>
      <PageHeader title="Suppliers" note="Who you buy from, what is on its way and what you still owe them." />
      <SampleFrame module="suppliers and purchases">
        <div className="overflow-hidden rounded-card border border-line bg-surface">
          <DataTable
            label="Sample suppliers"
            rows={sampleSuppliers}
            columns={[
              { header: "Supplier", cell: (row) => <span className="font-medium">{row.name}</span> },
              { header: "Supplies", cell: (row) => row.supplies },
              { header: "Last order", cell: (row) => row.lastOrder },
              { header: "Status", cell: (row) => <Chip tone={row.status === "Delivered" ? "ok" : "brand"}>{row.status}</Chip> },
              { header: "You owe", align: "right", cell: (row) => row.weOwe },
            ]}
            mobile={(row) => (
              <div className="flex items-start justify-between gap-3">
                <span className="min-w-0"><span className="block font-medium">{row.name}</span><span className="block text-sm text-muted">{row.supplies}</span></span>
                <span className="shrink-0 text-right"><span className="block">{row.weOwe}</span><span className="text-sm text-muted">{row.status}</span></span>
              </div>
            )}
          />
        </div>
      </SampleFrame>
    </Page>
  );
}
