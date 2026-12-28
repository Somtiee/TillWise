import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { OpenEntry } from "@/components/entry/open-entry";
import { type LedgerRow, LedgerTable } from "@/components/ledger-table";
import { Page } from "@/components/shell/page";
import { Card, PageHeader } from "@/components/ui/card";
import { Back } from "@/components/ui/facts";
import { Figure } from "@/components/ui/figure";
import { Chip, Empty } from "@/components/ui/states";
import { Pager, UrlFilters, UrlPeriod } from "@/components/ui/url-filters";
import { today } from "@/core/context";
import { formatAmount } from "@/core/money";
import { runQuery } from "@/core/operations";
import { listAccounts } from "@/modules/accounts";
import { listTransactions } from "@/modules/ledger";
import { ledgerFilters, pageOf } from "../../../../filters";
import { managerCtx } from "../../../../page-context";
import { PERIODS } from "../../../../period";
import type { Account } from "../page";

export const metadata: Metadata = { title: "Account" };

export default async function AccountPage({ params, searchParams }: PageProps<"/finance/accounts/[id]">) {
  const ctx = await managerCtx();
  const { id } = await params;
  const query = await searchParams;
  const account = ((await runQuery(ctx, listAccounts, { includeClosed: true })) as unknown as Account[]).find((item) => item.id === id);
  if (!account) notFound();
  const found = (await runQuery(ctx, listTransactions, { ...ledgerFilters(query, ctx), accountId: id, page: pageOf(query.page) })) as unknown as { rows: LedgerRow[]; total: number; page: number; pageSize: number };
  const holds = account.balance.minor !== 0;
  return (
    <Page>
      <Back href="/finance/accounts">Accounts</Back>
      <PageHeader title={account.name} note={account.kind === "cash" ? "Cash" : "Bank account or wallet"}>
        {!account.closed && <OpenEntry entry={{ kind: "account", account: { id, name: account.name, openingBalance: formatAmount(account.openingBalance.minor, ctx.business.currency), closed: account.closed } }}>Edit</OpenEntry>}
        {(account.closed || !holds) && (
          <OpenEntry variant="ghost" entry={{ kind: "confirm", command: "update_account", input: { accountId: id, closed: !account.closed }, title: account.closed ? `Reopen ${account.name}?` : `Close ${account.name}?`, note: account.closed ? "It can be used for new entries again." : "It can no longer be used for new entries. Its history stays.", label: account.closed ? "Reopen" : "Close account" }}>
            {account.closed ? "Reopen" : "Close account"}
          </OpenEntry>
        )}
      </PageHeader>
      <UrlFilters search="Search entries" count={query.period ? 1 : 0}>
        <UrlPeriod options={[{ value: "all", label: "All dates" }, ...PERIODS]} fallback="all" today={today(ctx.business.timezone)} />
      </UrlFilters>
      <Card flush order={1}>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-line px-4 py-4 sm:px-5">
          <span className="text-muted">Recorded balance now {account.closed && <Chip>Closed</Chip>}</span>
          <Figure value={account.balance.display} className="text-xl sm:text-2xl" />
        </div>
        {found.rows.length === 0 ? <Empty icon="coin" title="No entries here">Sales, expenses and transfers through this account appear in this list.</Empty> : <LedgerTable rows={found.rows} />}
        <Pager total={found.total} page={found.page} pageSize={found.pageSize} />
      </Card>
    </Page>
  );
}
