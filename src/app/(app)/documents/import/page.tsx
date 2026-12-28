import type { Metadata } from "next";
import Link from "next/link";
import { When } from "@/components/documents/parts";
import { NewImport } from "@/components/imports/start-import";
import { Page } from "@/components/shell/page";
import { Card, PageHeader } from "@/components/ui/card";
import { Back } from "@/components/ui/facts";
import { Chip } from "@/components/ui/states";
import { runQuery } from "@/core/operations";
import { IMPORTS } from "@/imports/fields";
import type { ImportKind } from "@/imports/types";
import { listImports } from "@/modules/imports";
import { managerCtx } from "../../../page-context";

export const metadata: Metadata = { title: "Import a spreadsheet" };

interface Past { id: string; kind: ImportKind; status: "draft" | "imported" | "discarded"; summary: { created: number; updated: number } | null; at: Date; title: string; by: string | null }

export default async function ImportPage() {
  const ctx = await managerCtx();
  const past = ((await runQuery(ctx, listImports, {})) as unknown as Past[]).filter((item) => item.status !== "discarded");
  return (
    <Page>
      <Back href="/documents">Documents</Back>
      <PageHeader title="Import a spreadsheet" note="Bring in what you already have. Every row is checked and shown to you before anything is saved." />
      <Card className="@container"><NewImport /></Card>
      {past.length > 0 && (
        <Card title="Earlier imports" flush order={1} className="mt-4">
          <ul className="divide-y divide-line">
            {past.map((item) => (
              <li key={item.id}>
                <Link href={`/documents/import/${item.id}`} className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-page sm:px-5">
                  <span className="min-w-0"><span className="block truncate font-medium">{IMPORTS[item.kind].title} from {item.title}</span><span className="block text-sm text-muted"><When at={item.at} />{item.by && `, ${item.by}`}</span></span>
                  {item.status === "imported" ? <Chip tone="ok" icon="check">{(item.summary?.created ?? 0) + (item.summary?.updated ?? 0)} saved</Chip> : <Chip tone="warn">Not finished</Chip>}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </Page>
  );
}
