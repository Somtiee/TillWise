import type { Metadata } from "next";
import Link from "next/link";
import { fullDate } from "@/components/charts/format";
import { FileMark } from "@/components/documents/parts";
import { SearchForm } from "@/components/documents/search-form";
import { Notice } from "@/components/entry/parts";
import { Page } from "@/components/shell/page";
import { Card, PageHeader } from "@/components/ui/card";
import { Back } from "@/components/ui/facts";
import { Chip, Empty } from "@/components/ui/states";
import { runQuery } from "@/core/operations";
import { CATEGORIES } from "@/documents/categories";
import { excerpt } from "@/documents/passages";
import { searchDocuments } from "@/modules/document-search";
import { pageCtx } from "../../../page-context";

export const metadata: Metadata = { title: "Search inside documents" };

interface Result {
  documentId: string; title: string; categoryName: string; fileName: string; mimeType: string; reference: string | null; documentDate: string | null; supplier: string | null; customer: string | null; href: string;
  matched: string[]; passages: { place: string | null; text: string; matched: string[] }[];
}

const EXAMPLES = ["delivery fee", "when does the agreement end", "invoice number", "who pays for repairs"];

export default async function SearchPage({ searchParams }: PageProps<"/documents/search">) {
  const ctx = await pageCtx();
  const params = await searchParams;
  const question = (typeof params.q === "string" ? params.q : "").trim().slice(0, 500);
  const category = CATEGORIES.find((item) => item.key === params.category)?.key;
  const found = question.length > 1
    ? ((await runQuery(ctx, searchDocuments, { question, ...(category && { category }), limit: 15 })) as { results: Result[]; searched: number; note: string | null; meaningUsed: boolean })
    : null;
  return (
    <Page>
      <Back href="/documents">Documents</Back>
      <PageHeader title="Search inside documents" note="Ask in your own words, or give a number or a name. You see the passage it was found in." />
      <SearchForm question={question} category={category} />
      {found?.note && <div className="mb-4"><Notice>{found.note}</Notice></div>}
      <Card flush>
        {!found ? (
          <Empty icon="search" title="What are you looking for?">
            <span className="mt-2 flex flex-wrap justify-center gap-2">{EXAMPLES.map((text) => <Link key={text} href={`/documents/search?q=${encodeURIComponent(text)}`} className="press inline-flex min-h-11 items-center rounded-control border border-line px-3 font-medium text-brand hover:border-line-strong">{text}</Link>)}</span>
          </Empty>
        ) : found.results.length === 0 ? (
          <Empty icon="search" title="Nothing matches">{found.searched} document{found.searched === 1 ? " was" : "s were"} searched. Pictures and scans can only be found by their name and details.</Empty>
        ) : (
          <ol className="divide-y divide-line">
            {found.results.map((row) => (
              <li key={row.documentId} className="flex gap-3 px-4 py-4 sm:px-5">
                <FileMark mimeType={row.mimeType} />
                <div className="min-w-0 flex-1">
                  <Link href={row.href} className="font-semibold break-words hover:text-brand hover:underline">{row.title}</Link>
                  <p className="text-sm break-words text-muted">{[row.categoryName, row.supplier ?? row.customer, row.reference, row.documentDate && fullDate(row.documentDate)].filter(Boolean).join(", ")}</p>
                  {row.passages.map((passage, index) => (
                    <blockquote key={index} className="mt-2.5 border-l-2 border-line-strong pl-3 text-sm">
                      {passage.place && <cite className="block font-semibold not-italic">{passage.place}</cite>}
                      <p className="break-words">{excerpt(passage.text, question, 320)}</p>
                    </blockquote>
                  ))}
                  <p className="mt-2.5 flex flex-wrap gap-1.5">{row.matched.map((how) => <Chip key={how} tone={how === "Exact number" ? "ok" : how === "Similar meaning" ? "brand" : "neutral"}>{how}</Chip>)}</p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </Page>
  );
}
