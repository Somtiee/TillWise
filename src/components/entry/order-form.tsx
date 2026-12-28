"use client";

import { useState } from "react";
import { Icon } from "@/components/icons";
import { type Entry, useUi } from "@/components/shell/ui-state";
import { Button } from "@/components/ui/button";
import { AmountField, SelectField, TextField } from "@/components/ui/field";
import { EntrySheet, type EntryProps, Notice } from "./parts";
import { useList, useSubmit } from "./use-entry";

type SupplierOption = { id: string; name: string };
type ProductOption = { id: string; name: string; unit: string; cost?: { display: string; minor: number } };

interface Line {
  productId: string;
  quantity: string;
  unitCost: string;
}

export function OrderForm({ supplier: preset, quotationId, prefill, ...props }: EntryProps & {
  supplier?: { id: string; name: string };
  quotationId?: string;
  prefill?: Extract<Entry, { kind: "order" }>["prefill"];
}) {
  const { session } = useUi();
  const { submit, busy, error } = useSubmit("create_purchase_order", props.close, ({ orderId }) => `/suppliers/orders/${orderId}`);
  const suppliers = useList<SupplierOption>("list_suppliers", { limit: 200 });
  const products = useList<ProductOption>("list_products", { limit: 500 });
  const [supplierId, setSupplierId] = useState(preset?.id ?? "");
  const [expectedOn, setExpectedOn] = useState("");
  const [deliveryFee, setDeliveryFee] = useState(prefill?.deliveryFee ?? "");
  const [paymentTerms, setTerms] = useState(prefill?.paymentTerms ?? "");
  const [note, setNote] = useState("");
  const [lines, setLines] = useState<Line[]>(
    prefill?.items?.length
      ? prefill.items.map((item) => ({ productId: item.productId, quantity: item.quantity, unitCost: item.unitCost }))
      : [{ productId: "", quantity: "", unitCost: "" }],
  );

  const update = (index: number, patch: Partial<Line>) => setLines((prev) => prev.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  const add = () => setLines((prev) => [...prev, { productId: "", quantity: "", unitCost: "" }]);
  const drop = (index: number) => setLines((prev) => (prev.length === 1 ? prev : prev.filter((_, i) => i !== index)));

  const valid = supplierId && lines.every((line) => line.productId && Number(line.quantity) > 0 && Number(line.unitCost) >= 0);
  return (
    <EntrySheet
      {...props}
      title="New purchase order"
      description="Plan what to buy. Stock does not change until the goods arrive."
      submitLabel="Save draft"
      busy={busy}
      error={error}
      disabled={!valid}
      onSubmit={() =>
        submit({
          supplierId,
          quotationId: quotationId || undefined,
          expectedOn: expectedOn || undefined,
          deliveryFee: deliveryFee || undefined,
          paymentTerms: paymentTerms || undefined,
          note: note || undefined,
          items: lines.map(({ productId, quantity, unitCost }) => ({ productId, quantity, unitCost })),
        })
      }
    >
      <SelectField label="Supplier" value={supplierId} onChange={(e) => setSupplierId(e.target.value)} required>
        <option value="">Choose a supplier…</option>
        {suppliers.rows?.map((item) => (
          <option key={item.id} value={item.id}>{item.name}</option>
        ))}
      </SelectField>
      <TextField label="Expected delivery" type="date" value={expectedOn} onChange={(e) => setExpectedOn(e.target.value)} />
      <fieldset>
        <legend className="mb-1.5 text-sm font-semibold">Items</legend>
        <ul className="space-y-3">
          {lines.map((line, index) => {
            const product = (products.rows ?? []).find((p) => p.id === line.productId);
            return (
              <li key={index} className="space-y-2 rounded-control border border-line p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <SelectField label="Product" value={line.productId} onChange={(e) => update(index, { productId: e.target.value })} required>
                      <option value="">Choose…</option>
                      {products.rows?.map((item) => (
                        <option key={item.id} value={item.id}>{item.name} ({item.unit})</option>
                      ))}
                    </SelectField>
                  </div>
                  {lines.length > 1 && (
                    <Button type="button" variant="ghost" size="sm" onClick={() => drop(index)} aria-label="Remove line">
                      <Icon name="close" className="size-4" />
                    </Button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <TextField label={`Qty${product ? ` (${product.unit})` : ""}`} value={line.quantity} onChange={(e) => update(index, { quantity: e.target.value })} required inputMode="decimal" />
                  <AmountField label={`Unit cost (${session.currency})`} value={line.unitCost} onValue={(v) => update(index, { unitCost: v })} />
                </div>
              </li>
            );
          })}
        </ul>
        <Button type="button" variant="ghost" size="sm" onClick={add} className="mt-2">+ Add item</Button>
      </fieldset>
      <AmountField label={`Delivery fee (${session.currency})`} value={deliveryFee} onValue={setDeliveryFee} />
      <TextField label="Payment terms" value={paymentTerms} onChange={(e) => setTerms(e.target.value)} maxLength={120} placeholder="Net 30" />
      <TextField label="Note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
      {!valid && <Notice tone="brand">Pick a supplier and fill in every item to save the draft.</Notice>}
    </EntrySheet>
  );
}

export function ReceiveOrderForm({ entry, ...props }: EntryProps & { entry: Extract<Entry, { kind: "receive_order" }> }) {
  const { session } = useUi();
  const { submit, busy, error } = useSubmit("receive_stock", props.close, () => `/suppliers/orders/${entry.orderId}`);
  const [quantities, setQuantities] = useState<Record<string, string>>(
    Object.fromEntries(entry.items.map((item) => [item.productId, item.outstanding])),
  );
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [fullyPaid, setFullyPaid] = useState(false);
  const totalMinor = entry.items.reduce((sum, item) => {
    const qty = Number(quantities[item.productId] ?? "0");
    return sum + Math.round(qty * item.unitCostMinor);
  }, 0);
  const valid = entry.items.some((item) => Number(quantities[item.productId] ?? "0") > 0);
  return (
    <EntrySheet
      {...props}
      title={`Receive against PO #${entry.orderNumber}`}
      description={`Record what actually arrived from ${entry.supplier.name}. Only what you confirm here goes into stock.`}
      submitLabel="Record delivery"
      busy={busy}
      error={error}
      disabled={!valid}
      onSubmit={() => {
        const items = entry.items
          .map((item) => ({ productId: item.productId, quantity: quantities[item.productId] ?? "0", unitCostMinor: item.unitCostMinor }))
          .filter((item) => Number(item.quantity) > 0)
          .map((item) => ({ productId: item.productId, quantity: item.quantity, unitCost: (item.unitCostMinor / 100).toFixed(2) }));
        submit({
          orderId: entry.orderId,
          supplierId: entry.supplier.id,
          items,
          reference: reference || undefined,
          note: note || undefined,
          ...(fullyPaid ? { payment: { method: "cash" } } : {}),
        });
      }}
    >
      <ul className="space-y-2">
        {entry.items.map((item) => (
          <li key={item.productId} className="rounded-control border border-line p-3">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-medium">{item.name}</span>
              <span className="text-sm text-muted">Outstanding {item.outstanding} {item.unit} at {item.unitCost}</span>
            </div>
            <TextField
              label={`Receiving (${item.unit})`}
              value={quantities[item.productId] ?? ""}
              onChange={(e) => setQuantities((prev) => ({ ...prev, [item.productId]: e.target.value }))}
              inputMode="decimal"
              max={item.outstandingMilli / 1000}
            />
          </li>
        ))}
      </ul>
      <TextField label="Supplier invoice number" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={60} />
      <TextField label="Note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
      <label className="flex min-h-11 cursor-pointer items-center gap-3">
        <input type="checkbox" checked={fullyPaid} onChange={(e) => setFullyPaid(e.target.checked)} className="size-5 shrink-0 accent-(--brand)" />
        <span>Paid cash in full now</span>
      </label>
      <p className="text-right text-sm text-muted">Delivery total so far: <span className="font-semibold text-ink">{session.currency} {(totalMinor / 100).toFixed(2)}</span></p>
    </EntrySheet>
  );
}
