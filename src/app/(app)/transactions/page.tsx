import type { Metadata } from "next";
import { OpenEntry } from "@/components/entry/open-entry";
import { type LedgerRow, LedgerTable } from "@/components/ledger-table";
import { Page } from "@/components/shell/page";
import { Card, PageHeader } from "@/components/ui/card";
import { Empty } from "@/components/ui/states";
import { ExportLink, Pager, UrlFilters, UrlPeriod, UrlSelect } from "@/components/ui/url-filters";
import { hasRole, today } from "@/core/context";
import { runQuery } from "@/core/operations";
import { sentence } from "@/core/text";
import { ENTRY_TYPES, listTransactions } from "@/modules/ledger";
import { ENTRY_LABELS, ledgerFilters, pageOf } from "../../filters";
import { pageCtx } from "../../page-context";
import { PERIODS } from "../../period";

export const metadata: Metadata = { title: "Transactions" };

const FILTERS = ["q", "type", "status", "method", "period", "account"];

export default async function TransactionsPage({ searchParams }: PageProps<"/transactions">) {
  const ctx = await pageCtx();
  const params = await searchParams;
  const { rows, total, page, pageSize } = (await runQuery(ctx, listTransactions, { ...ledgerFilters(params, ctx), page: pageOf(params.page) })) as unknown as { rows: LedgerRow[]; total: number; page: number; pageSize: number };
  const active = FILTERS.filter((name) => params[name]).length;
  const types = hasRole(ctx.role, "manager") ? ENTRY_TYPES : ENTRY_TYPES.slice(0, 4);

  return (
    <Page>
      <PageHeader title="Transactions" note="Every sale, payment, expense and transfer. A mistake is voided and recorded again, so the history stays complete.">
        <OpenEntry entry={{ kind: "sale" }} variant="primary" icon="plus">Record sale</OpenEntry>
        <OpenEntry entry={{ kind: "expense" }}>Add expense</OpenEntry>
        <ExportLink name="transactions" />
      </PageHeader>
      <UrlFilters search="Search transactions" count={active - (params.q ? 1 : 0)}>
        <UrlPeriod options={[{ value: "all", label: "All dates" }, ...PERIODS]} fallback="all" today={today(ctx.business.timezone)} />
        <UrlSelect name="type" label="Type" options={[{ value: "", label: "Every type" }, ...types.map((value) => ({ value, label: ENTRY_LABELS[value] }))]} />
        <UrlSelect name="status" label="Status" options={[{ value: "", label: "Any status" }, { value: "recorded", label: "Recorded" }, { value: "owing", label: "Money still owed" }, { value: "voided", label: "Voided" }]} />
        <UrlSelect name="method" label="Paid by" options={[{ value: "", label: "Any method" }, ...["cash", "transfer", "card", "other"].map((value) => ({ value, label: sentence(value) }))]} />
        <UrlSelect name="sort" label="Sort" fallback="newest" options={[{ value: "newest", label: "Newest first" }, { value: "oldest", label: "Oldest first" }, { value: "largest", label: "Largest first" }, { value: "smallest", label: "Smallest first" }]} />
      </UrlFilters>
      <Card flush order={1}>
        {rows.length === 0 ? (
          active ? (
            <Empty icon="search" title="Nothing matches these filters">Try other dates or another type.</Empty>
          ) : (
            <Empty icon="transactions" title="Nothing recorded yet" action={<OpenEntry entry={{ kind: "sale" }} variant="primary">Record the first sale</OpenEntry>}>
              Each entry you make appears here with who made it and when.
            </Empty>
          )
        ) : (
          <LedgerTable rows={rows} />
        )}
        <Pager total={total} page={page} pageSize={pageSize} />
      </Card>
    </Page>
  );
}
