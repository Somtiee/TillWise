"use client";

import { useEffect, useState } from "react";
import { query } from "@/client/api";
import { type Entry, useUi } from "@/components/shell/ui-state";
import { AmountField, SelectField, TextField } from "@/components/ui/field";
import { Figure } from "@/components/ui/figure";
import { Segmented } from "@/components/ui/segmented";
import { formatAmount, lineTotal, money, parseAmount, parseQuantity } from "@/core/money";
import { type EntryProps, EntrySheet, isAmount, isQuantity, MoneyFields, More, Notice } from "./parts";
import { addTo, type PickedLine, PickedLines, type PickProduct, ProductKeys } from "./product-picker";
import { useList, useSubmit } from "./use-entry";

const lineCost = (line: PickedLine, currency: string) => lineTotal(parseQuantity(line.quantity), parseAmount(line.amount, currency));

export function OrderForm({ entry, ...props }: EntryProps & { entry: Extract<Entry, { kind: "order" }> }) {
  const { session } = useUi();
  const { currency } = session;
  const { supplier: preset, quotationId, prefill } = entry;
  const suppliers = useList<{ id: string; name: string }>(preset ? null : "list_suppliers", { limit: 100 });
  const { submit, busy, error } = useSubmit("create_purchase_order", props.close, ({ orderId }) => `/suppliers/orders/${orderId}`);
  const [supplierId, setSupplier] = useState(preset?.id ?? "");
  const [lines, setLines] = useState<PickedLine[]>([]);
  const [expectedOn, setExpectedOn] = useState("");
  const [deliveryFee, setDeliveryFee] = useState(prefill?.deliveryFee ?? "");
  const [paymentTerms, setTerms] = useState(prefill?.paymentTerms ?? "");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const show = (minor: number) => money(minor, currency).display;
  const pick = (item: PickProduct) => setLines((current) => addTo(current, item, formatAmount(item.cost?.minor ?? 0, currency)));
  const wanted = JSON.stringify(prefill?.items ?? []);
  useEffect(() => {
    const items = JSON.parse(wanted) as { productId: string; quantity: string; unitCost: string }[];
    if (!items.length) return;
    let live = true;
    Promise.all(items.map((item) => query<PickProduct>("get_product", { productId: item.productId }))).then(
      (found) => live && setLines(found.map((product, index) => ({ product, quantity: items[index]!.quantity, amount: items[index]!.unitCost }))),
      (failure: Error) => live && setProblem(failure.message),
    );
    return () => {
      live = false;
    };
  }, [wanted]);

  const ready = lines.filter((line) => isQuantity(line.quantity) && isAmount(line.amount));
  const total = ready.reduce((sum, line) => sum + lineCost(line, currency), isAmount(deliveryFee) ? parseAmount(deliveryFee, currency) : 0);
  return (
    <EntrySheet
      {...props}
      title="New purchase order"
      description="A plan to buy. Nothing goes into stock and nothing is owed until goods arrive."
      submitLabel="Save draft"
      busy={busy}
      disabled={!supplierId || !lines.length || ready.length < lines.length}
      error={error ?? problem ?? suppliers.error}
      onSubmit={() =>
        submit({
          supplierId,
          quotationId,
          expectedOn: expectedOn || undefined,
          deliveryFee: deliveryFee || undefined,
          paymentTerms: paymentTerms || undefined,
          note: note || undefined,
          items: lines.map((line) => ({ productId: line.product.id, quantity: line.quantity, unitCost: line.amount })),
        })
      }
      summary={
        <div className="mb-3 flex items-end justify-between gap-4">
          <span className="text-sm text-muted">Order total{deliveryFee && <span className="block">With delivery</span>}</span>
          <Figure value={show(total)} className="text-2xl" />
        </div>
      }
    >
      {preset ? (
        <p className="rounded-control bg-sunken px-3 py-2.5"><span className="text-muted">Supplier: </span><span className="font-semibold">{preset.name}</span></p>
      ) : (
        <SelectField label="Supplier" value={supplierId} onChange={(event) => setSupplier(event.target.value)} required hint={suppliers.rows?.length === 0 ? "Add the supplier first." : undefined}>
          <option value="">Choose who to order from</option>
          {suppliers.rows?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </SelectField>
      )}
      {!!prefill?.left?.length && (
        <Notice>
          <p className="font-semibold">Not carried over from the quotation:</p>
          <ul className="list-disc pl-4">{prefill.left.map((reason) => <li key={reason}>{reason}</li>)}</ul>
        </Notice>
      )}
      <ProductKeys lines={lines} onPick={pick} />
      <PickedLines lines={lines} onLines={setLines} amountLabel="Cost of one" total={(line) => (ready.includes(line) ? show(lineCost(line, currency)) : "")} />
      <TextField label="Expected delivery" type="date" value={expectedOn} min={session.today} onChange={(event) => setExpectedOn(event.target.value)} />
      <More label="Delivery fee, terms and note" open={Boolean(prefill?.deliveryFee || prefill?.paymentTerms)}>
        <div className="grid grid-cols-2 gap-3">
          <AmountField label={`Delivery fee (${currency})`} value={deliveryFee} onValue={setDeliveryFee} />
          <TextField label="Payment terms" value={paymentTerms} onChange={(event) => setTerms(event.target.value)} maxLength={120} placeholder="30 days" autoComplete="off" />
        </div>
        <TextField label="Note" value={note} onChange={(event) => setNote(event.target.value)} maxLength={300} autoComplete="off" />
      </More>
    </EntrySheet>
  );
}

const TERMS = [
  { value: "later", label: "Pay later" },
  { value: "part", label: "Part paid" },
  { value: "full", label: "Paid now" },
] as const;

export function ReceiveOrderForm({ entry, ...props }: EntryProps & { entry: Extract<Entry, { kind: "receive_order" }> }) {
  const { session } = useUi();
  const { currency } = session;
  const { submit, busy, error } = useSubmit("receive_stock", props.close, ({ purchaseId }) => `/transactions/purchases/${purchaseId}`);
  const [quantities, setQuantities] = useState<Record<string, string>>(() => Object.fromEntries(entry.items.map((item) => [item.productId, ""])));
  const [occurredOn, setOccurredOn] = useState(session.today);
  const [reference, setReference] = useState("");
  const [dueOn, setDueOn] = useState("");
  const [note, setNote] = useState("");
  const [terms, setTerms] = useState<(typeof TERMS)[number]["value"]>("later");
  const [method, setMethod] = useState("transfer");
  const [accountId, setAccount] = useState("");
  const [paid, setPaid] = useState("");
  const show = (minor: number) => money(minor, currency).display;
  const typed = (id: string) => quantities[id] ?? "";
  const arrived = entry.items.filter((item) => isQuantity(typed(item.productId)));
  const unfinished = entry.items.some((item) => typed(item.productId) !== "" && Number(typed(item.productId)) !== 0 && !isQuantity(typed(item.productId)));
  const tooMany = arrived.filter((item) => parseQuantity(typed(item.productId)) > parseQuantity(item.outstanding));
  const total = arrived.reduce((sum, item) => sum + lineTotal(parseQuantity(typed(item.productId)), item.unitCostMinor), 0);
  const owed = terms === "later" ? total : terms === "part" && isAmount(paid) ? Math.max(0, total - parseAmount(paid, currency)) : 0;
  const fill = (id: string, value: string) => setQuantities((current) => ({ ...current, [id]: value }));
  return (
    <EntrySheet
      {...props}
      title={`Receive goods for PO #${entry.orderNumber}`}
      description={`Count what ${entry.supplier.name} actually brought. Only that goes into stock; the rest stays on order.`}
      submitLabel="Add to stock"
      busy={busy}
      error={error}
      disabled={!arrived.length || unfinished || tooMany.length > 0}
      onSubmit={() =>
        submit({
          orderId: entry.orderId,
          supplierId: entry.supplier.id,
          items: arrived.map((item) => ({ productId: item.productId, quantity: typed(item.productId), unitCost: formatAmount(item.unitCostMinor, currency) })),
          payment: terms === "later" ? undefined : { method, accountId: accountId || undefined, amount: terms === "part" ? paid : undefined },
          reference: reference || undefined,
          dueOn: dueOn || undefined,
          occurredOn,
          note: note || undefined,
        })
      }
      summary={
        <div className="mb-3 flex items-end justify-between gap-4">
          <span className="text-sm text-muted">Value received{owed > 0 && <span className="block">Leaves {show(owed)} to pay</span>}</span>
          <Figure value={show(total)} className="text-2xl" />
        </div>
      }
    >
      <ul className="space-y-3">
        {entry.items.map((item) => {
          const over = tooMany.includes(item);
          return (
            <li key={item.productId} className="rounded-control border border-line p-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 font-semibold break-words">{item.name}</span>
                <span className="shrink-0 text-sm text-muted">{item.unitCost} each</span>
              </div>
              <div className="mt-2 flex items-end gap-2">
                <AmountField label={`Arrived (${item.unit})`} wrap="flex-1" value={typed(item.productId)} onValue={(value) => fill(item.productId, value)} placeholder="0" hint={`${item.outstanding} still to come`} />
                <button type="button" onClick={() => fill(item.productId, item.outstanding)} className="press mb-5 h-11 shrink-0 rounded-control border border-line bg-surface px-3 text-sm font-semibold hover:border-line-strong">All of it</button>
              </div>
              {over && <p className="mt-1 text-sm text-danger">More than was ordered. Record the extra as a separate delivery.</p>}
            </li>
          );
        })}
      </ul>
      <Segmented label="Payment" options={TERMS} value={terms} onChange={setTerms} className="w-full" />
      {terms === "part" && <AmountField label={`Paid now (${currency})`} value={paid} onValue={setPaid} required />}
      {terms !== "later" && <MoneyFields accountLabel="From" method={method} onMethod={setMethod} accountId={accountId} onAccount={setAccount} />}
      <More label="Invoice, date and note">
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Supplier's invoice" value={reference} onChange={(event) => setReference(event.target.value)} maxLength={60} autoComplete="off" />
          <TextField label="Pay it by" type="date" value={dueOn} onChange={(event) => setDueOn(event.target.value)} />
        </div>
        <TextField label="Arrived on" type="date" value={occurredOn} max={session.today} onChange={(event) => setOccurredOn(event.target.value)} required />
        <TextField label="Note" value={note} onChange={(event) => setNote(event.target.value)} maxLength={300} autoComplete="off" />
      </More>
    </EntrySheet>
  );
}

export function InvoiceForm({ purchase, prefill, ...props }: EntryProps & Pick<Extract<Entry, { kind: "supplier_invoice" }>, "purchase" | "prefill">) {
  const { session } = useUi();
  const { currency } = session;
  const { submit, busy, error } = useSubmit("record_supplier_invoice", props.close);
  const [reference, setReference] = useState(prefill?.reference ?? purchase.reference ?? "");
  const [total, setTotal] = useState(prefill?.total ?? formatAmount(purchase.totalMinor, currency));
  const [invoicedOn, setInvoicedOn] = useState(prefill?.invoicedOn ?? session.today);
  const [dueOn, setDueOn] = useState(prefill?.dueOn ?? purchase.dueOn ?? "");
  const gap = isAmount(total) ? parseAmount(total, currency) - purchase.totalMinor : 0;
  return (
    <EntrySheet
      {...props}
      title={`Invoice for delivery ${purchase.number}`}
      description="The supplier's bill for goods that already arrived. It adds no stock and no expense, and you never owe the same goods twice."
      submitLabel="Record invoice"
      busy={busy}
      error={error}
      disabled={!isAmount(total)}
      onSubmit={() => submit({ purchaseId: purchase.id, reference, total, invoicedOn: invoicedOn || undefined, dueOn: dueOn || undefined })}
    >
      <TextField label="Invoice number" value={reference} onChange={(event) => setReference(event.target.value)} required maxLength={60} autoComplete="off" autoFocus />
      <AmountField label={`Invoice total (${currency})`} value={total} onValue={setTotal} required hint={`The goods received are worth ${money(purchase.totalMinor, currency).display}.`} />
      <div className="grid grid-cols-2 gap-3">
        <TextField label="Invoice date" type="date" value={invoicedOn} onChange={(event) => setInvoicedOn(event.target.value)} />
        <TextField label="Pay it by" type="date" value={dueOn} min={invoicedOn || undefined} onChange={(event) => setDueOn(event.target.value)} />
      </div>
      {gap !== 0 && (
        <Notice>
          The invoice asks for {money(Math.abs(gap), currency).display} {gap > 0 ? "more" : "less"} than the goods you received. Check it with the supplier. What you owe stays at the value of the goods.
        </Notice>
      )}
    </EntrySheet>
  );
}
