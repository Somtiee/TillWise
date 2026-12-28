"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { AmountField, SelectField, TextField } from "@/components/ui/field";
import { Icon } from "@/components/icons";
import { useUi } from "@/components/shell/ui-state";
import { EntrySheet, Notice, type EntryProps } from "./parts";
import { useList, useSubmit } from "./use-entry";

type SupplierOption = { id: string; name: string };
type ProductOption = { id: string; name: string; unit: string };

interface Line {
  productId?: string;
  name: string;
  description: string;
  unit: string;
  quantity: string;
  unitCost: string;
}

export function QuotationForm({ supplier: preset, ...props }: EntryProps & { supplier?: { id: string; name: string } }) {
  const { session } = useUi();
  const { submit, busy, error } = useSubmit("save_quotation", props.close, ({ quotationId }) => `/suppliers/quotations/${quotationId}`);
  const suppliers = useList<SupplierOption>("list_suppliers", { limit: 200 });
  const products = useList<ProductOption>("list_products", { limit: 500 });
  const [supplierId, setSupplierId] = useState(preset?.id ?? "");
  const [quotedOn, setQuotedOn] = useState(session.today);
  const [validUntil, setValidUntil] = useState("");
  const [deliveryDays, setDeliveryDays] = useState("");
  const [deliveryFee, setDeliveryFee] = useState("");
  const [paymentTerms, setTerms] = useState("");
  const [conditions, setConditions] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<Line[]>([{ name: "", description: "", unit: "unit", quantity: "", unitCost: "" }]);

  const update = (index: number, patch: Partial<Line>) => setLines((prev) => prev.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  const addLine = () => setLines((prev) => [...prev, { name: "", description: "", unit: "unit", quantity: "", unitCost: "" }]);
  const dropLine = (index: number) => setLines((prev) => (prev.length === 1 ? prev : prev.filter((_, i) => i !== index)));
  const pickProduct = (index: number, product: ProductOption | null) => {
    update(index, product
      ? { productId: product.id, name: product.name, description: product.name, unit: product.unit }
      : { productId: undefined, name: "", description: "" });
  };

  const valid = supplierId && lines.every((line) => line.description.trim() && Number(line.quantity) > 0 && Number(line.unitCost) >= 0);
  return (
    <EntrySheet
      {...props}
      title="Save a quotation"
      description="Record what a supplier quoted you, so you can compare it with others."
      submitLabel="Save quotation"
      busy={busy}
      error={error}
      disabled={!valid}
      onSubmit={() =>
        submit({
          supplierId,
          quotedOn,
          validUntil: validUntil || undefined,
          deliveryDays: deliveryDays ? Number(deliveryDays) : undefined,
          deliveryFee: deliveryFee || undefined,
          paymentTerms: paymentTerms || undefined,
          conditions: conditions || undefined,
          notes: notes || undefined,
          items: lines.map((line) => ({
            productId: line.productId,
            description: line.description.trim(),
            unit: line.unit.trim() || "unit",
            quantity: line.quantity,
            unitCost: line.unitCost,
          })),
        })
      }
    >
      <SelectField label="Supplier" value={supplierId} onChange={(e) => setSupplierId(e.target.value)} required>
        <option value="">Choose a supplier…</option>
        {suppliers.rows?.map((item) => (
          <option key={item.id} value={item.id}>{item.name}</option>
        ))}
      </SelectField>
      <div className="grid grid-cols-2 gap-3">
        <TextField label="Quoted on" type="date" value={quotedOn} onChange={(e) => setQuotedOn(e.target.value)} required />
        <TextField label="Valid until" type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
      </div>
      <fieldset>
        <legend className="mb-1.5 text-sm font-semibold">Lines</legend>
        <ul className="space-y-3">
          {lines.map((line, index) => (
            <li key={index} className="space-y-2 rounded-control border border-line p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <SelectField
                    label="Product"
                    value={line.productId ?? ""}
                    onChange={(e) => {
                      const found = (products.rows ?? []).find((p) => p.id === e.target.value) ?? null;
                      pickProduct(index, found);
                    }}
                  >
                    <option value="">Off-catalogue</option>
                    {products.rows?.map((item) => (
                      <option key={item.id} value={item.id}>{item.name} ({item.unit})</option>
                    ))}
                  </SelectField>
                </div>
                {lines.length > 1 && (
                  <Button type="button" variant="ghost" size="sm" onClick={() => dropLine(index)} aria-label="Remove line">
                    <Icon name="close" className="size-4" />
                  </Button>
                )}
              </div>
              <TextField label="Description" value={line.description} onChange={(e) => update(index, { description: e.target.value })} required maxLength={200} />
              <div className="grid grid-cols-3 gap-2">
                <TextField label="Qty" value={line.quantity} onChange={(e) => update(index, { quantity: e.target.value })} required inputMode="decimal" />
                <TextField label="Unit" value={line.unit} onChange={(e) => update(index, { unit: e.target.value })} required maxLength={40} />
                <AmountField label={`Unit cost (${session.currency})`} value={line.unitCost} onValue={(v) => update(index, { unitCost: v })} />
              </div>
            </li>
          ))}
        </ul>
        <Button type="button" variant="ghost" size="sm" onClick={addLine} className="mt-2">+ Add line</Button>
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        <AmountField label={`Delivery fee (${session.currency})`} value={deliveryFee} onValue={setDeliveryFee} />
        <TextField label="Delivery lead (days)" type="number" min={0} max={365} value={deliveryDays} onChange={(e) => setDeliveryDays(e.target.value)} />
      </div>
      <TextField label="Payment terms" value={paymentTerms} onChange={(e) => setTerms(e.target.value)} maxLength={120} placeholder="Net 30" />
      <TextField label="Additional conditions" value={conditions} onChange={(e) => setConditions(e.target.value)} maxLength={600} />
      <TextField label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} />
      {!valid && <Notice tone="brand">Pick a supplier and fill in each line to save.</Notice>}
    </EntrySheet>
  );
}
