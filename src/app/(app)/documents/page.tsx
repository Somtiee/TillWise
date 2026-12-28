import type { Metadata } from "next";
import { Icon } from "@/components/icons";
import { Page } from "@/components/shell/page";
import { PageHeader } from "@/components/ui/card";
import { Chip, SampleFrame } from "@/components/ui/states";
import { sampleDocuments } from "@/sample/data";

export const metadata: Metadata = { title: "Documents" };

export default function DocumentsPage() {
  return (
    <Page>
      <PageHeader title="Documents" note="Receipts, invoices and contracts, kept with the records they belong to and searchable by the copilot." />
      <div className="rise mb-4 flex flex-col items-start gap-4 rounded-card border border-line bg-surface p-5 sm:flex-row sm:items-center">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-control bg-brand-soft text-brand"><Icon name="upload" className="size-6" /></span>
        <div>
          <h2 className="font-semibold">Uploads open once Box is connected</h2>
          <p className="text-muted">Files will be stored in your business&rsquo;s own Box account. Until then nothing can be uploaded here.</p>
        </div>
      </div>
      <SampleFrame module="the document vault">
        <ul className="grid gap-2 @xl:grid-cols-2 @xl:gap-3 @4xl:grid-cols-4">
          {sampleDocuments.map((file) => (
            <li key={file.id} className="flex items-center gap-3 rounded-card border border-line bg-surface p-4 @4xl:flex-col @4xl:items-start @4xl:gap-5">
              <span className="torn flex h-14 w-11 shrink-0 items-center justify-center bg-brand-soft pb-1.5 text-brand"><Icon name="documents" /></span>
              <span className="min-w-0 flex-1 @4xl:w-full">
                <span className="block truncate font-medium">{file.name}</span>
                <span className="block text-sm text-muted">{file.added}, {file.size}</span>
              </span>
              <Chip>{file.kind}</Chip>
            </li>
          ))}
        </ul>
      </SampleFrame>
    </Page>
  );
}
