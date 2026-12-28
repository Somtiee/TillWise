"use client";

import { useState } from "react";
import { Icon } from "@/components/icons";
import { type Entry, useUi } from "@/components/shell/ui-state";
import { Button, IconButton } from "@/components/ui/button";
import { AmountField, SelectField, TextField } from "@/components/ui/field";
import { Figure } from "@/components/ui/figure";
import { lineTotal, money, parseAmount, parseQuantity } from "@/core/money";
import { type EntryProps, EntrySheet, isAmount, isQuantity, More } from "./parts";
import { type PickedLine, type PickProduct, ProductKeys } from "./product-picker";
import { useList, useSubmit } from "./use-entry";

interface Line {
  key: string;
  product?: PickProduct;
  description: string;
  unit: string;
  /** How much of the product's own unit one quoted unit holds, when they differ. */
  holds: string;
  quantity: string;
  unitCost: string;
}

const sameUnit = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function QuotationForm({ entry, ...props }: EntryProps & { entry: Extract<Entry, { kind: "quotation" }> }) {
  const { session } = useUi();
  const { currency } = session;
  const preset = entry.supplier;
  const suppliers = useList<{ id: string; name: string }>(preset ? null : "list_suppliers", { limit: 100 });
  const { submit, busy, error } = useSubmit("save_quotation", props.close, ({ quotationId }) => `/suppliers/quotations/${quotationId}`);
  const [supplierId, setSupplier] = useState(preset?.id ?? "");
  const [lines, setLines] = useState<Line[]>([]);
  const [quotedOn, setQuotedOn] = useState(session.today);
  const [validUntil, setValidUntil] = useState("");
  const [deliveryDays, setDeliveryDays] = useState("");
  const [deliveryFee, setDeliveryFee] = useState("");
  const [paymentTerms, setTerms] = useState("");
  const [conditions, setConditions] = useState("");
  const [notes, setNotes] = useState("");

  const change = (key: string, fields: Partial<Line>) => setLines((current) => current.map((line) => (line.key === key ? { ...line, ...fields } : line)));
  const add = (product?: PickProduct) =>
    setLines((current) =>
      product && current.some((line) => line.product?.id === product.id)
        ? current
        : [...current, { key: crypto.randomUUID(), product, description: product?.name ?? "", unit: product?.unit ?? "unit", holds: "", quantity: "1", unitCost: "" }],
    );
  const done = (line: Line) => line.description.trim() !== "" && line.unit.trim() !== "" && isQuantity(line.quantity) && isAmount(line.unitCost) && (line.holds === "" || isQuantity(line.holds));
  const ready = lines.filter(done);
  const cost = (line: Line) => lineTotal(parseQuantity(line.quantity), parseAmount(line.unitCost, currency));
  const show = (minor: number) => money(minor, currency).display;
  const total = ready.reduce((sum, line) => sum + cost(line), isAmount(deliveryFee) ? parseAmount(deliveryFee, currency) : 0);
  const picked: PickedLine[] = lines.flatMap((line) => (line.product ? [{ product: line.product, quantity: line.quantity || "0", amount: line.unitCost }] : []));
  return (
    <EntrySheet
      {...props}
      title="Save a quotation"
      description="What a supplier offered you, so you can compare it with others. It orders nothing."
      submitLabel="Save quotation"
      busy={busy}
      disabled={!supplierId || !lines.length || ready.length < lines.length}
      error={error ?? suppliers.error}
      onSubmit={() =>
        submit({
          supplierId,
          quotedOn,
          validUntil: validUntil || undefined,
          deliveryDays: deliveryDays === "" ? undefined : Number(deliveryDays),
          deliveryFee: deliveryFee || undefined,
          paymentTerms: paymentTerms || undefined,
          conditions: conditions || undefined,
          notes: notes || undefined,
          items: lines.map((line) => ({
            productId: line.product?.id,
            description: line.description.trim(),
            unit: line.unit.trim(),
            holds: line.product && !sameUnit(line.unit, line.product.unit) && line.holds ? line.holds : undefined,
            quantity: line.quantity,
            unitCost: line.unitCost,
          })),
        })
      }
      summary={
        <div className="mb-3 flex items-end justify-between gap-4">
          <span className="text-sm text-muted">Quoted total{deliveryFee && <span className="block">With delivery</span>}</span>
          <Figure value={show(total)} className="text-2xl" />
        </div>
      }
    >
      {preset ? (
        <p className="rounded-control bg-sunken px-3 py-2.5"><span className="text-muted">Supplier: </span><span className="font-semibold">{preset.name}</span></p>
      ) : (
        <SelectField label="Supplier" value={supplierId} onChange={(event) => setSupplier(event.target.value)} required hint={suppliers.rows?.length === 0 ? "Add the supplier first." : undefined}>
          <option value="">Choose who quoted</option>
          {suppliers.rows?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </SelectField>
      )}
      <ProductKeys lines={picked} onPick={add} />
      {lines.length > 0 && (
        <ul aria-label="On this quotation" className="space-y-3">
          {lines.map((line) => {
            const name = line.product?.name ?? (line.description.trim() || "item");
            const converts = line.product && line.unit.trim() !== "" && !sameUnit(line.unit, line.product.unit);
            return (
              <li key={line.key} className="space-y-3 rounded-control border border-line p-3">
                <div className="flex items-start justify-between gap-2">
                  {line.product ? <span className="min-w-0 flex-1 pt-2 font-semibold break-words">{line.product.name}</span> : <TextField label="What is it?" wrap="flex-1" value={line.description} onChange={(event) => change(line.key, { description: event.target.value })} required maxLength={200} autoComplete="off" />}
                  <IconButton name="close" label={`Remove ${name}`} onClick={() => setLines((current) => current.filter((other) => other.key !== line.key))} />
                </div>
                <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_minmax(0,4fr)] gap-2">
                  <AmountField label="Quantity" aria-label={`Quantity of ${name}`} value={line.quantity} onValue={(quantity) => change(line.key, { quantity })} required />
                  <TextField label="Unit" aria-label={`Unit of ${name}`} value={line.unit} onChange={(event) => change(line.key, { unit: event.target.value })} required maxLength={40} autoComplete="off" />
                  <AmountField label="Cost of one" aria-label={`Cost of one ${name}`} value={line.unitCost} onValue={(unitCost) => change(line.key, { unitCost })} placeholder="0.00" required />
                </div>
                {converts && (
                  <AmountField
                    label={`One ${line.unit.trim()} holds how many ${line.product!.unit}?`}
                    value={line.holds}
                    onValue={(holds) => change(line.key, { holds })}
                    hint={`You stock it per ${line.product!.unit}. Without this, its cost can't be compared or ordered.`}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      <Button type="button" variant="ghost" size="sm" onClick={() => add()}><Icon name="plus" className="size-4" />Something not in your products</Button>
      <div className="grid grid-cols-2 gap-3">
        <AmountField label={`Delivery fee (${currency})`} value={deliveryFee} onValue={setDeliveryFee} />
        <TextField label="Days to deliver" inputMode="numeric" value={deliveryDays} onChange={(event) => setDeliveryDays(event.target.value.replace(/\D/g, "").slice(0, 3))} autoComplete="off" />
      </div>
      <More label="Dates, terms and conditions">
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Quoted on" type="date" value={quotedOn} max={session.today} onChange={(event) => setQuotedOn(event.target.value)} required />
          <TextField label="Good until" type="date" value={validUntil} min={quotedOn} onChange={(event) => setValidUntil(event.target.value)} />
        </div>
        <TextField label="Payment terms" value={paymentTerms} onChange={(event) => setTerms(event.target.value)} maxLength={120} placeholder="Half now, half in 30 days" autoComplete="off" />
        <TextField label="Conditions" value={conditions} onChange={(event) => setConditions(event.target.value)} maxLength={600} placeholder="No returns on opened bags" autoComplete="off" />
        <TextField label="Your notes" value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={300} autoComplete="off" />
      </More>
    </EntrySheet>
  );
}
