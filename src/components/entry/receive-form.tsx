"use client";

import { useEffect, useState } from "react";
import { query } from "@/client/api";
import { type ProductRef, useUi } from "@/components/shell/ui-state";
import { AmountField, SelectField, TextField } from "@/components/ui/field";
import { Figure } from "@/components/ui/figure";
import { Segmented } from "@/components/ui/segmented";
import { formatAmount, lineTotal, money, parseAmount, parseQuantity } from "@/core/money";
import { type EntryProps, EntrySheet, isAmount, isQuantity, MoneyFields, More } from "./parts";
import { addTo, type PickedLine, PickedLines, type PickProduct, ProductKeys } from "./product-picker";
import { useList, useSubmit } from "./use-entry";

const TERMS = [
  { value: "full", label: "Paid now" },
  { value: "part", label: "Part paid" },
  { value: "later", label: "Pay later" },
] as const;

export function ReceiveForm({ product, ...props }: EntryProps & { product?: ProductRef }) {
  const { session } = useUi();
  const { currency } = session;
  const suppliers = useList<{ id: string; name: string }>("list_suppliers", { limit: 100 });
  const { submit, busy, error } = useSubmit("receive_stock", props.close, ({ purchaseId }) => `/transactions/purchases/${purchaseId}`);
  const [lines, setLines] = useState<PickedLine[]>([]);
  const [supplierId, setSupplier] = useState("");
  const [terms, setTerms] = useState<(typeof TERMS)[number]["value"]>("full");
  const [method, setMethod] = useState("transfer");
  const [accountId, setAccount] = useState("");
  const [paid, setPaid] = useState("");
  const [reference, setReference] = useState("");
  const [occurredOn, setOccurredOn] = useState(session.today);
  const [note, setNote] = useState("");
  const show = (minor: number) => money(minor, currency).display;
  const pick = (item: PickProduct) => setLines((current) => addTo(current, item, formatAmount(item.cost?.minor ?? 0, currency)));
  const startWith = product?.id;
  useEffect(() => {
    if (startWith) query<PickProduct>("get_product", { productId: startWith }).then((item) => setLines([{ product: item, quantity: "1", amount: formatAmount(item.cost?.minor ?? 0, currency) }]), () => {});
  }, [startWith, currency]);

  const ready = lines.filter((line) => isQuantity(line.quantity) && isAmount(line.amount));
  const cost = (line: PickedLine) => lineTotal(parseQuantity(line.quantity), parseAmount(line.amount, currency));
  const total = ready.reduce((sum, line) => sum + cost(line), 0);
  const owed = terms === "later" ? total : terms === "part" && isAmount(paid) ? Math.max(0, total - parseAmount(paid, currency)) : 0;
  return (
    <EntrySheet
      {...props}
      title="Receive stock"
      description="Goods bought to sell. They become a cost when they are sold, so this is not an expense."
      submitLabel="Add to stock"
      busy={busy}
      disabled={!lines.length || ready.length < lines.length}
      error={error ?? suppliers.error}
      onSubmit={() =>
        submit({
          supplierId: supplierId || undefined,
          items: lines.map((line) => ({ productId: line.product.id, quantity: line.quantity, unitCost: line.amount })),
          payment: terms === "later" ? undefined : { method, accountId: accountId || undefined, amount: terms === "part" ? paid : undefined },
          reference: reference || undefined,
          note: note || undefined,
          occurredOn,
        })
      }
      summary={
        <div className="mb-3 flex items-end justify-between gap-4">
          <span className="text-sm text-muted">Total cost{owed > 0 && <span className="block">Leaves {show(owed)} to pay</span>}</span>
          <Figure value={show(total)} className="text-2xl" />
        </div>
      }
    >
      <ProductKeys lines={lines} onPick={pick} />
      <PickedLines lines={lines} onLines={setLines} amountLabel="Cost of one" total={(line) => (ready.includes(line) ? show(cost(line)) : "")} />
      <SelectField label={terms === "full" ? "Supplier (optional)" : "Supplier"} value={supplierId} required={terms !== "full"} onChange={(event) => setSupplier(event.target.value)} hint={terms !== "full" && suppliers.rows?.length === 0 ? "Add the supplier first, so you know who to pay." : undefined}>
        <option value="">{terms === "full" ? "Not recorded" : "Choose who is owed"}</option>
        {suppliers.rows?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </SelectField>
      <Segmented label="Payment" options={TERMS} value={terms} onChange={setTerms} className="w-full" />
      {terms === "part" && <AmountField label={`Paid now (${currency})`} value={paid} onValue={setPaid} required />}
      {terms !== "later" && <MoneyFields accountLabel="From" method={method} onMethod={setMethod} accountId={accountId} onAccount={setAccount} />}
      <More label="Invoice number, date and note">
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Supplier's invoice" value={reference} onChange={(event) => setReference(event.target.value)} maxLength={60} autoComplete="off" />
          <TextField label="Date" type="date" value={occurredOn} max={session.today} onChange={(event) => setOccurredOn(event.target.value)} required />
        </div>
        <TextField label="Note" value={note} onChange={(event) => setNote(event.target.value)} maxLength={300} autoComplete="off" />
      </More>
    </EntrySheet>
  );
}
