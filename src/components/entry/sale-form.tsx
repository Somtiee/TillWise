"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { command } from "@/client/api";
import { useUi } from "@/components/shell/ui-state";
import { MakePaper } from "@/components/reports/make-paper";
import { Button, IconButton } from "@/components/ui/button";
import { AmountField, SelectField, TextField } from "@/components/ui/field";
import { Figure } from "@/components/ui/figure";
import { Segmented } from "@/components/ui/segmented";
import { formatAmount, lineTotal, money, parseAmount, parseQuantity } from "@/core/money";
import { saleTotals } from "@/core/sale-math";
import { Check, type EntryProps, EntrySheet, isAmount, isQuantity, MoneyFields, More, Notice } from "./parts";
import { addTo, type PickedLine, PickedLines, type PickProduct, ProductKeys } from "./product-picker";
import { useList, useSubmit } from "./use-entry";

type Terms = "full" | "part" | "credit";
const TERMS = [
  { value: "full", label: "Paid in full" },
  { value: "part", label: "Part paid" },
  { value: "credit", label: "On credit" },
] as const;

interface Tax {
  id: string;
  name: string;
  rate: string;
  rateMilli: number;
  byDefault: boolean;
}
interface Draft {
  id: string;
  label: string;
  sale: { customerId?: string; items: { productId: string; quantity: string; unitPrice?: string }[]; discount?: string; taxRateIds?: string[]; payment?: { method: string; amount?: string }; reference?: string; note?: string };
}

export function SaleForm({ customer, ...props }: EntryProps & { customer?: { id: string; name: string } }) {
  const { session } = useUi();
  const { currency } = session;
  const router = useRouter();
  const customers = useList<{ id: string; name: string }>("list_customers", { limit: 100 });
  const taxes = useList<Tax>("list_tax_rates");
  const drafts = useList<Draft>("list_sale_drafts");
  const { submit, busy, error } = useSubmit("record_sale", props.close, ({ saleId }) => `/transactions/sales/${saleId}`);
  const save = useSubmit("save_sale_draft", props.close);
  const [lines, setLines] = useState<PickedLine[]>([]);
  const [customerId, setCustomerId] = useState(customer?.id ?? "");
  const [newCustomer, setNewCustomer] = useState<string | null>(null);
  const [terms, setTerms] = useState<Terms>("full");
  const [method, setMethod] = useState("cash");
  const [accountId, setAccount] = useState("");
  const [paid, setPaid] = useState("");
  const [discount, setDiscount] = useState("");
  const [chosenTaxes, setTaxes] = useState<string[] | null>(null);
  const [occurredOn, setOccurredOn] = useState(session.today);
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [oversell, setOversell] = useState(false);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  // The same integer arithmetic the server uses. The server works the sale out again itself when it is recorded.
  const show = (minor: number) => money(minor, currency).display;
  const ready = lines.filter((line) => isQuantity(line.quantity) && isAmount(line.amount));
  const priced = ready.map((line) => ({ quantityMilli: parseQuantity(line.quantity), unitPriceMinor: parseAmount(line.amount, currency) }));
  const taxIds = chosenTaxes ?? taxes.rows?.filter((tax) => tax.byDefault).map((tax) => tax.id) ?? [];
  const discountMinor = isAmount(discount) ? parseAmount(discount, currency) : 0;
  const taxRates = taxes.rows?.filter((tax) => taxIds.includes(tax.id)) ?? [];
  const subtotal = priced.reduce((sum, line) => sum + lineTotal(line.quantityMilli, line.unitPriceMinor), 0);
  const tooMuch = discountMinor > subtotal;
  const totals = saleTotals({ lines: priced, discountMinor: tooMuch ? 0 : discountMinor, taxRates });
  const total = totals.totalMinor;
  const owed = terms === "credit" ? total : terms === "part" && isAmount(paid) ? Math.max(0, total - parseAmount(paid, currency)) : 0;
  const short = ready.filter((line) => parseQuantity(line.quantity) > Math.max(0, Math.round(Number(line.product.onHand) * 1000)));
  const repriced = discountMinor > 0 || ready.some((line) => parseAmount(line.amount, currency) !== line.product.price.minor);
  const adjusted = totals.discountMinor > 0 || totals.taxLines.length > 0;

  const pick = (product: PickProduct) => setLines((current) => addTo(current, product, formatAmount(product.price.minor, currency)));
  const sale = () => ({
    items: lines.map((line) => ({ productId: line.product.id, quantity: line.quantity, unitPrice: line.amount })),
    customerId: customerId || undefined,
    discount: discountMinor ? discount : undefined,
    taxRateIds: taxIds,
    payment: terms === "credit" ? undefined : { method, accountId: accountId || undefined, amount: terms === "part" ? paid : undefined },
    reference: reference || undefined,
    note: note || undefined,
  });

  async function addCustomer() {
    if (!newCustomer?.trim()) return;
    try {
      const outcome = await command("create_customer", { name: newCustomer }, crypto.randomUUID());
      const made = outcome.status === "executed" ? (outcome.result as { customerId: string }).customerId : "";
      customers.rows?.push({ id: made, name: newCustomer.trim() });
      setCustomerId(made);
      setNewCustomer(null);
      setProblem(null);
    } catch (failure) {
      setProblem((failure as Error).message);
    }
  }

  async function resume(draft: Draft) {
    const { query } = await import("@/client/api");
    const found = await Promise.all(draft.sale.items.map((item) => query<PickProduct>("get_product", { productId: item.productId }).catch(() => null)));
    setLines(draft.sale.items.flatMap((item, index) => (found[index] ? [{ product: found[index], quantity: item.quantity, amount: item.unitPrice ?? formatAmount(found[index].price.minor, currency) }] : [])));
    setCustomerId(draft.sale.customerId ?? "");
    setDiscount(draft.sale.discount ?? "");
    if (draft.sale.taxRateIds) setTaxes(draft.sale.taxRateIds);
    setTerms(!draft.sale.payment ? "credit" : draft.sale.payment.amount ? "part" : "full");
    setMethod(draft.sale.payment?.method ?? "cash");
    setPaid(draft.sale.payment?.amount ?? "");
    setReference(draft.sale.reference ?? "");
    setNote(draft.sale.note ?? "");
    setDraftId(draft.id);
  }

  async function discard(draft: Draft) {
    try {
      await command("discard_sale_draft", { draftId: draft.id }, crypto.randomUUID());
      drafts.rows?.splice(drafts.rows.indexOf(draft), 1);
      setProblem(null);
      router.refresh();
    } catch (failure) {
      setProblem((failure as Error).message);
    }
  }

  const customerName = customers.rows?.find((customer) => customer.id === customerId)?.name;
  return (
    <EntrySheet
      {...props}
      title={draftId ? "Finish a saved sale" : "Record a sale"}
      submitLabel="Record sale"
      busy={busy}
      disabled={!lines.length || ready.length < lines.length || tooMuch || (short.length > 0 && !oversell)}
      error={problem ?? error ?? save.error ?? customers.error}
      onSubmit={() => submit({ ...sale(), occurredOn, allowNegativeStock: (short.length > 0 && oversell) || undefined, draftId: draftId ?? undefined })}
      second={
        <Button size="lg" busy={save.busy} disabled={!lines.length} onClick={() => save.submit({ draftId: draftId ?? undefined, label: `${customerName ?? "Walk-in"}, ${lines.map((line) => line.product.name).join(", ")}`.slice(0, 120), sale: sale() })}>
          Save for later
        </Button>
      }
      summary={
        <div className="mb-3">
          {adjusted && (
            <dl className="mb-2 space-y-0.5 text-sm text-muted tabular-nums">
              <div className="flex justify-between"><dt>Subtotal</dt><dd>{show(totals.subtotalMinor)}</dd></div>
              {totals.discountMinor > 0 && <div className="flex justify-between"><dt>Discount</dt><dd>−{show(totals.discountMinor)}</dd></div>}
              {totals.taxLines.map((tax, index) => <div key={index} className="flex justify-between"><dt>{tax.name} {taxRates[index]?.rate}</dt><dd>{show(tax.amountMinor)}</dd></div>)}
            </dl>
          )}
          <div className="flex items-end justify-between gap-4">
            <span className="text-sm text-muted">Total{owed > 0 && <span className="block">Leaves {show(owed)} owing</span>}</span>
            <Figure value={show(total)} className="text-2xl" />
          </div>
        </div>
      }
    >
      {!draftId && !lines.length && !!drafts.rows?.length && (
        <ul aria-label="Saved sales" className="divide-y divide-line rounded-control border border-line">
          {drafts.rows.slice(0, 5).map((draft) => (
            <li key={draft.id} className="flex items-center gap-1 pr-1">
              <button type="button" onClick={() => resume(draft)} className="press min-h-12 min-w-0 flex-1 px-3 py-2 text-left hover:bg-sunken">
                <span className="block truncate text-sm font-semibold">{draft.label}</span>
                <span className="block text-xs text-muted">Saved, not recorded. Tap to finish</span>
              </button>
              <MakePaper kind="customer_quotation" params={{ draftId: draft.id }}>Quotation</MakePaper>
              <IconButton name="close" label={`Discard ${draft.label}`} onClick={() => discard(draft)} />
            </li>
          ))}
        </ul>
      )}
      <ProductKeys lines={lines} onPick={pick} />
      <PickedLines
        lines={lines}
        onLines={setLines}
        amountLabel="Price"
        total={(line) => (isQuantity(line.quantity) && isAmount(line.amount) ? show(lineTotal(parseQuantity(line.quantity), parseAmount(line.amount, currency))) : "")}
        warn={(line) => short.includes(line) && <p className="mt-2 text-sm font-medium text-warn">Records show only {line.product.onHand} {line.product.unit} left.</p>}
      />
      {short.length > 0 && (
        <Notice>
          <p>If the goods are really there, count the shelf first. Or sell anyway, and the record goes below zero until you count.</p>
          <Check checked={oversell} onChange={setOversell}>{session.isOwner ? "Sell anyway, below zero" : "Ask the owner to allow it"}</Check>
        </Notice>
      )}
      <Segmented label="Payment" options={TERMS} value={terms} onChange={setTerms} className="w-full" />
      {terms === "part" && <AmountField label={`Paid now (${currency})`} value={paid} onValue={setPaid} required />}
      {terms !== "credit" && <MoneyFields method={method} onMethod={setMethod} accountId={accountId} onAccount={setAccount} />}
      {newCustomer === null ? (
        <SelectField
          label={terms === "full" ? "Customer (optional)" : "Customer"}
          value={customerId}
          required={terms !== "full"}
          onChange={(event) => (event.target.value === "new" ? setNewCustomer("") : setCustomerId(event.target.value))}
        >
          <option value="">{terms === "full" ? "Walk-in" : "Choose who owes the balance"}</option>
          {customers.rows?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          <option value="new">Add a new customer…</option>
        </SelectField>
      ) : (
        <div className="flex items-end gap-2">
          <TextField
            wrap="flex-1"
            label="New customer's name"
            value={newCustomer}
            autoFocus
            maxLength={120}
            autoComplete="off"
            onChange={(event) => setNewCustomer(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              addCustomer();
            }}
          />
          <Button onClick={addCustomer}>Add</Button>
          <IconButton name="close" label="Choose from the list instead" className="size-11!" onClick={() => setNewCustomer(null)} />
        </div>
      )}
      <More label="Discount, tax, date and notes" open={draftId !== null && Boolean(discount || reference || note)}>
        <div className="grid grid-cols-2 gap-3">
          <AmountField label={`Discount (${currency})`} value={discount} onValue={setDiscount} placeholder="0.00" hint={tooMuch ? <span className="text-danger">More than the subtotal</span> : undefined} />
          <TextField label="Date" type="date" value={occurredOn} max={session.today} onChange={(event) => setOccurredOn(event.target.value)} required />
        </div>
        {!!taxes.rows?.length && (
          <fieldset>
            <legend className="mb-1 text-sm font-semibold">Taxes on this sale</legend>
            {taxes.rows.map((tax) => (
              <Check key={tax.id} checked={taxIds.includes(tax.id)} onChange={(on) => setTaxes(on ? [...taxIds, tax.id] : taxIds.filter((id) => id !== tax.id))}>{tax.name} {tax.rate}</Check>
            ))}
          </fieldset>
        )}
        <TextField label="Your receipt or invoice number" value={reference} onChange={(event) => setReference(event.target.value)} maxLength={60} autoComplete="off" />
        <TextField label="Note" value={note} onChange={(event) => setNote(event.target.value)} maxLength={300} autoComplete="off" />
      </More>
      {repriced && !session.isOwner && <Notice tone="brand">A discount or a changed price waits for the owner's approval.</Notice>}
    </EntrySheet>
  );
}
