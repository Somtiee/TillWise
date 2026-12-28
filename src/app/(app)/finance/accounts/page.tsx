import type { Metadata } from "next";
import Link from "next/link";
import { OpenEntry } from "@/components/entry/open-entry";
import { Icon } from "@/components/icons";
import { FinanceTabs } from "@/components/section-tabs";
import { Page } from "@/components/shell/page";
import { Card, PageHeader } from "@/components/ui/card";
import { Facts } from "@/components/ui/facts";
import { Figure } from "@/components/ui/figure";
import { Chip } from "@/components/ui/states";
import type { Money } from "@/core/money";
import { runQuery } from "@/core/operations";
import { listAccounts } from "@/modules/accounts";
import { businessSummary } from "@/modules/insights";
import { managerCtx } from "../../../page-context";
import { today } from "@/core/context";

export const metadata: Metadata = { title: "Accounts" };

export interface Account {
  id: string;
  name: string;
  kind: "cash" | "bank";
  closed: boolean;
  openingBalance: Money;
  moneyIn: Money;
  moneyOut: Money;
  transfersIn: Money;
  transfersOut: Money;
  balance: Money;
}

export default async function AccountsPage() {
  const ctx = await managerCtx();
  const now = today(ctx.business.timezone);
  const [accounts, { cashHeldNow }] = await Promise.all([
    runQuery(ctx, listAccounts, { includeClosed: true }) as unknown as Promise<Account[]>,
    runQuery(ctx, businessSummary, { from: now, to: now }) as unknown as Promise<{ cashHeldNow: Money }>,
  ]);
  return (
    <Page>
      <PageHeader title="Finance" note="What each cash box and bank account should hold, from the entries recorded here.">
        <OpenEntry entry={{ kind: "transfer" }} variant="primary" icon="switch">Move money</OpenEntry>
        <OpenEntry entry={{ kind: "account" }} icon="plus">Add account</OpenEntry>
      </PageHeader>
      <FinanceTabs current="accounts" />
      <section className="rise mb-4 flex flex-wrap items-center justify-between gap-x-8 gap-y-4 rounded-card bg-till px-5 py-5 text-on-till">
        <div className="@container min-w-0 flex-1 basis-60"><p className="opacity-80">Recorded across all accounts</p><Figure fit={2.25} value={cashHeldNow.display} className="mt-1" /></div>
        <p className="flex max-w-md flex-1 basis-72 gap-2.5 text-sm opacity-90"><Icon name="alert" className="mt-0.5 size-4" />These balances are only as good as what has been entered. TILLWISE does not read your bank, so compare them with your statement and your till.</p>
      </section>
      <ul className="grid gap-4 @2xl:grid-cols-2">
        {accounts.map((account, index) => (
          <li key={account.id}>
            <Card order={index + 1} className="h-full" title={<span className="flex items-center gap-2">{account.name}{account.closed && <Chip>Closed</Chip>}</span>} action={<span className="text-sm text-muted">{account.kind === "cash" ? "Cash" : "Bank"}</span>}>
              <div className="@container"><Figure fit={1.875} value={account.balance.display} /></div>
              <div className="mt-3 border-t border-line pt-3">
                <Facts
                  rows={[
                    { label: "Opening balance", value: account.openingBalance.display },
                    { label: "Money in", value: account.moneyIn.display },
                    { label: "Money out", value: account.moneyOut.display },
                    { label: "Moved in from other accounts", value: account.transfersIn.display },
                    { label: "Moved out to other accounts", value: account.transfersOut.display },
                  ]}
                />
              </div>
              <Link href={`/finance/accounts/${account.id}`} className="mt-3 inline-flex min-h-9 items-center gap-1 font-semibold text-brand hover:underline">See its entries <Icon name="right" className="size-4" /></Link>
            </Card>
          </li>
        ))}
      </ul>
    </Page>
  );
}
