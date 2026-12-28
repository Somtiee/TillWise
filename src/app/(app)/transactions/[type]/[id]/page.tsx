import type { Metadata } from "next";
import { ENTRY_LABELS } from "@/app/filters";
import { fullDate } from "@/components/charts/format";
import { Papers } from "@/components/documents/papers";
import { OpenEntry } from "@/components/entry/open-entry";
import { PrintButton } from "@/components/print-button";
import { MakePaper } from "@/components/reports/make-paper";
import { Page } from "@/components/shell/page";
import { Card } from "@/components/ui/card";
import { Back, type FactRow, Facts } from "@/components/ui/facts";
import { Figure } from "@/components/ui/figure";
import { Chip } from "@/components/ui/states";
import { hasRole } from "@/core/context";
import type { Money } from "@/core/money";
import { type EntryType, getTransaction } from "@/modules/ledger";
import { pageCtx } from "../../../../page-context";
import { readOr404 } from "../../../../page-query";

export const metadata: Metadata = { title: "Transaction" };

interface Entry {
  type: EntryType;
  id: string;
  title: string;
  amount: Money;
  flow: "in" | "out" | "none";
  status: "posted" | "voided";
  voidReason: string | null;
  date: string;
  recordedBy: string | null;
  facts: FactRow[];
  voidCommand: "void_payment" | "void_expense" | "void_transfer" | "void_return" | null;
}

const VOID = {
  void_payment: { field: "paymentId", note: "For a payment entered by mistake. What it settled becomes owed again, and it leaves the account's balance." },
  void_expense: { field: "expenseId", note: "For an expense entered by mistake. It leaves your profit and the account's balance." },
  void_transfer: { field: "transferId", note: "For a transfer entered by mistake. Both accounts go back to what they held." },
  void_return: { field: "returnId", note: "For a return entered by mistake. Its goods come back out of stock and its refund is reversed." },
};

export default async function TransactionPage({ params }: PageProps<"/transactions/[type]/[id]">) {
  const ctx = await pageCtx();
  const entry = await readOr404<Entry>(ctx, getTransaction, await params);
  const receipt = entry.type === "payment" && entry.flow === "in" && entry.status === "posted";
  const label = ENTRY_LABELS[entry.type];
  return (
    <Page>
      <Back href="/transactions">Transactions</Back>
      <Card className="receipt mx-auto max-w-xl" title={label} action={entry.status === "voided" ? <Chip tone="danger">Voided</Chip> : <Chip tone="ok" icon="check">Recorded</Chip>}>
        <div className="@container">
          <p className="text-muted">{entry.title}</p>
          <Figure fit={2.25} value={entry.amount.display} className={`mt-1 ${entry.status === "voided" ? "line-through opacity-60" : ""}`} />
          <p className="mt-1 text-sm text-muted">{entry.flow === "in" ? "Money in" : entry.flow === "out" ? "Money out" : entry.type === "transfer" ? "Between your own accounts" : "No money moved with this entry"}, {fullDate(entry.date)}</p>
        </div>
        <div className="mt-5 border-t border-line pt-4">
          <Facts rows={[...entry.facts, entry.status === "voided" && { label: "Voided because", value: entry.voidReason ?? "" }, { label: "Recorded by", value: entry.recordedBy ?? "Someone" }]} />
        </div>
        <div className="mt-5 flex flex-wrap gap-2 print:hidden">
          <PrintButton />
          {receipt && <MakePaper size="md" icon="receipt" kind="payment_receipt" params={{ paymentId: entry.id }}>Make receipt</MakePaper>}
          {entry.voidCommand && (
            <OpenEntry variant="ghost" entry={{ kind: "confirm", command: entry.voidCommand, input: { [VOID[entry.voidCommand].field]: entry.id }, title: `Void this ${label.toLowerCase()}?`, note: `${VOID[entry.voidCommand].note} The record stays, marked as voided.`, label: "Void it", danger: true, ask: { field: "reason", label: "Why?", placeholder: "Wrong amount" } }}>Void</OpenEntry>
          )}
        </div>
      </Card>
      {entry.type === "expense" && hasRole(ctx.role, "manager") && (
        <div className="mx-auto mt-4 max-w-xl"><Papers ctx={ctx} record={{ type: "expense", id: entry.id, label: entry.title }} upload={{ category: "expense_receipt" }} /></div>
      )}
    </Page>
  );
}
