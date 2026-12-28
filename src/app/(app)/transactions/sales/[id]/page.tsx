import type { Metadata } from "next";
import { fullDate } from "@/components/charts/format";
import { OpenEntry } from "@/components/entry/open-entry";
import { PrintButton } from "@/components/print-button";
import { Papers } from "@/components/documents/papers";
import { Receipt } from "@/components/receipt";
import { Page } from "@/components/shell/page";
import { Card } from "@/components/ui/card";
import { Back, Facts } from "@/components/ui/facts";
import { Chip } from "@/components/ui/states";
import type { Money } from "@/core/money";
import { sentence } from "@/core/text";
import { getSale } from "@/modules/sales";
import { pageCtx } from "../../../../page-context";
import { readOr404 } from "../../../../page-query";
import Link from "next/link";

export const metadata: Metadata = { title: "Sale" };

interface Sale {
  id: string;
  number: number;
  date: string;
  recordedAt: Date;
  recordedBy: string | null;
  customer: { id: string; name: string; phone: string | null } | null;
  reference: string | null;
  note: string | null;
  status: "posted" | "voided";
  voidReason: string | null;
  paidState: "paid" | "part_paid" | "unpaid";
  items: { id: string; productId: string; name: string; unit: string; quantity: string; returned: string; returnable: string; unitPrice: Money; total: Money }[];
  subtotal: Money;
  discount: Money;
  taxes: { name: string; rate: string | null; amount: Money }[];
  total: Money;
  returned: Money;
  paid: Money;
  refunded: Money;
  owed: Money;
  payments: { id: string; date: string; amount: Money; partOf: Money | null; method: string; account: string | null; reference: string | null }[];
  imported: boolean;
  returns: { id: string; number: number; date: string; total: Money; refund: Money; reason: string; status: "posted" | "voided" }[];
  cost?: Money;
  profit?: Money;
}

export default async function SalePage({ params }: PageProps<"/transactions/sales/[id]">) {
  const ctx = await pageCtx();
  const sale = await readOr404<Sale>(ctx, getSale, { saleId: (await params).id });
  const live = sale.status === "posted";
  const owes = sale.owed.minor > 0;
  const time = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: ctx.business.timezone }).format(new Date(sale.recordedAt));
  return (
    <Page>
      <Back href="/transactions">Transactions</Back>
      <div className="grid items-start gap-5 @4xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <Receipt
          business={ctx.business.name}
          address={ctx.business.address}
          title={`${owes ? "Invoice" : "Receipt"} ${sale.reference ?? sale.number}`}
          voided={live ? null : sale.voidReason}
          facts={[
            { label: "Date", value: fullDate(sale.date) },
            { label: "Sale", value: String(sale.number) },
            { label: "Customer", value: sale.customer?.name ?? "Walk-in" },
          ]}
          items={sale.items.map((item) => ({ id: item.id, name: item.name, detail: `${item.quantity} ${item.unit} at ${item.unitPrice.display}${item.returned === "0" ? "" : `, ${item.returned} returned`}`, total: item.total }))}
          lines={[
            ...(sale.discount.minor || sale.taxes.length ? [{ label: "Subtotal", value: sale.subtotal.display }] : []),
            ...(sale.discount.minor ? [{ label: "Discount", value: `−${sale.discount.display}` }] : []),
            ...sale.taxes.map((tax) => ({ label: `${tax.name}${tax.rate ? ` ${tax.rate}` : ""}`, value: tax.amount.display })),
          ]}
          total={{ label: "Total", value: sale.total.display }}
          after={
            live
              ? [
                  ...(sale.returned.minor ? [{ label: "Returned", value: `−${sale.returned.display}` }] : []),
                  { label: "Paid", value: sale.paid.display },
                  ...(sale.refunded.minor ? [{ label: "Refunded", value: `−${sale.refunded.display}` }] : []),
                  ...(owes ? [{ label: "Still to pay", value: sale.owed.display, strong: true }] : []),
                ]
              : []
          }
          footer={<>{sale.note && <span className="mb-2 block text-paper-ink">{sale.note}</span>}{live && (owes ? "Thank you. Please keep this until it is paid." : "Paid in full. Thank you.")}</>}
        />
        <div className="grid min-w-0 gap-4 print:hidden">
          <Card title={`Sale ${sale.number}`} action={live ? <Chip tone={sale.paidState === "paid" ? "ok" : "warn"} icon={sale.paidState === "paid" ? "check" : undefined}>{sale.paidState === "paid" ? "Paid" : sale.paidState === "part_paid" ? "Part paid" : "Not paid"}</Chip> : <Chip tone="danger">Voided</Chip>}>
            <div className="mb-4 flex flex-wrap gap-2">
              {live && owes && <OpenEntry variant="primary" icon="in" entry={{ kind: "sale_payment", sale: { id: sale.id, number: sale.number, owed: sale.owed.display } }}>Record payment</OpenEntry>}
              <PrintButton />
              {live && sale.items.some((item) => item.returnable !== "0") && <OpenEntry icon="retry" entry={{ kind: "return", saleId: sale.id }}>Goods returned</OpenEntry>}
              {live && !sale.returns.some((item) => item.status === "posted") && (
                <OpenEntry
                  variant="ghost"
                  entry={{ kind: "confirm", command: "void_sale", input: { saleId: sale.id }, title: `Void sale ${sale.number}?`, note: "For a sale entered by mistake. Its goods go back in stock and its payments are reversed. The record stays, marked as voided.", label: "Void this sale", danger: true, ask: { field: "reason", label: "Why?", placeholder: "Entered twice" } }}
                >
                  Void
                </OpenEntry>
              )}
            </div>
            <Facts
              rows={[
                sale.cost && { label: "Cost of these goods", value: sale.cost.display },
                sale.profit && { label: "Gross profit", value: sale.profit.display },
                sale.customer?.phone && { label: "Phone", value: sale.customer.phone },
                sale.imported && { label: "Brought in", value: "From older records. Stock and account balances were not changed." },
                { label: "Recorded", value: `${sale.recordedBy ?? "Someone"}, ${time}` },
              ]}
            />
          </Card>
          <Card title="Payments" flush>
            {sale.payments.length === 0 ? (
              <p className="px-4 pt-1 pb-4 text-muted sm:px-5">No money received for this sale yet.</p>
            ) : (
              <ul className="divide-y divide-line pb-1">
                {sale.payments.map((payment) => (
                  <li key={payment.id}>
                    <Link href={`/transactions/payment/${payment.id}`} className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-page sm:px-5">
                      <span className="min-w-0"><span className="block font-medium">{sentence(payment.method)}{payment.account ? payment.account.toLowerCase() !== payment.method && ` into ${payment.account}` : ", from older records"}</span><span className="block text-sm text-muted">{fullDate(payment.date)}{payment.reference && `, ${payment.reference}`}{payment.partOf && `, part of ${payment.partOf.display}`}</span></span>
                      <span className="figures shrink-0">{payment.amount.display}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Papers
            ctx={ctx}
            record={{ type: "sale", id: sale.id, label: `Sale ${sale.number}` }}
            upload={{ category: "sales_invoice", customerId: sale.customer?.id }}
            make={live ? [{ kind: "sales_invoice", label: "Make invoice", params: { saleId: sale.id } }] : []}
          />
          {sale.returns.length > 0 && (
            <Card title="Returns" flush>
              <ul className="divide-y divide-line pb-1">
                {sale.returns.map((item) => (
                  <li key={item.id}>
                    <Link href={`/transactions/return/${item.id}`} className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-page sm:px-5">
                      <span className="min-w-0"><span className="block font-medium">Return {item.number} {item.status === "voided" && <Chip tone="danger">Voided</Chip>}</span><span className="block text-sm text-muted">{fullDate(item.date)}, {item.reason}{item.refund.minor > 0 && `, ${item.refund.display} refunded`}</span></span>
                      <span className="figures shrink-0">{item.total.display}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>
    </Page>
  );
}
