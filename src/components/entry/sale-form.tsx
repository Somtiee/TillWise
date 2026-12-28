"use client";

import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { useUi } from "@/components/shell/ui-state";
import { Button, IconButton } from "@/components/ui/button";
import { AmountField, SelectField, TextField } from "@/components/ui/field";
import { Figure } from "@/components/ui/figure";
import { Segmented } from "@/components/ui/segmented";
import { Skeleton } from "@/components/ui/states";
import { lineTotal, money, parseAmount, parseQuantity } from "@/core/money";
import { type EntryProps, EntrySheet, MethodField } from "./forms";
import { useList, useSubmit } from "./use-entry";

interface Product {
  id: string;
  name: string;
  unit: string;
  onHand: string;
  price: { minor: number; display: string };
}
interface Line {
  key: number;
  productId: string;
  quantity: string;
}
type Terms = "full" | "part" | "credit";

const TERMS = [
  { value: "full", label: "Paid in full" },
  { value: "part", label: "Part paid" },
  { value: "credit", label: "On credit" },
] as const;

export function SaleForm(props: EntryProps) {
  const { session } = useUi();
  const products = useList<Product>("list_products", { limit: 100 });
  const customers = useList<{ id: string; name: string }>("list_customers", { limit: 100 });
  const { submit, busy, error } = useSubmit("record_sale", props.close);
  const [lines, setLines] = useState<Line[]>([{ key: 0, productId: "", quantity: "1" }]);
  const [customerId, setCustomerId] = useState("");
  const [terms, setTerms] = useState<Terms>("full");
  const [method, setMethod] = useState("cash");
  const [paid, setPaid] = useState("");
  const [occurredOn, setOccurredOn] = useState(session.today);
  const change = (key: number, fields: Partial<Line>) => setLines((current) => current.map((line) => (line.key === key ? { ...line, ...fields } : line)));

  // A preview with the same integer arithmetic the server uses. The server prices the sale itself when it is recorded.
  const find = (line: Line) => products.rows?.find((product) => product.id === line.productId);
  let total = 0;
  for (const line of lines) {
    const product = find(line);
    if (product && /^\d{1,9}(\.\d{1,3})?$/.test(line.quantity)) total += lineTotal(parseQuantity(line.quantity), product.price.minor);
  }
  let owed: string | null = null;
  if (terms === "credit") owed = money(total, session.currency).display;
  if (terms === "part" && /^\d{1,12}(\.\d{1,2})?$/.test(paid)) owed = money(Math.max(0, total - parseAmount(paid, session.currency)), session.currency).display;

  return (
    <EntrySheet
      {...props}
      title="Record a sale"
      submitLabel="Record sale"
      busy={busy}
      error={error ?? products.error ?? customers.error}
      onSubmit={() =>
        submit({
          items: lines.map(({ productId, quantity }) => ({ productId, quantity })),
          customerId: customerId || undefined,
          payment: terms === "credit" ? undefined : { method, amount: terms === "part" ? paid : undefined },
          occurredOn,
        })
      }
      summary={
        <div className="mb-3 flex items-end justify-between gap-4">
          <span className="text-sm text-muted">Total{owed && <span className="block">Leaves {owed} owing</span>}</span>
          <Figure value={money(total, session.currency).display} className="text-2xl" />
        </div>
      }
    >
      {!products.rows ? (
        <Skeleton className="h-20" />
      ) : products.rows.length === 0 ? (
        <p className="rounded-control bg-warn-soft px-3 py-2.5 text-warn">Add a product before recording a sale, so its price and stock are known.</p>
      ) : (
        <div>
          <ul>
            <AnimatePresence initial={false}>
              {lines.map((line, index) => {
                const product = find(line);
                return (
                  <motion.li key={line.key} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}>
                    <div className="flex items-start gap-2 pb-3">
                      <SelectField
                        wrap="flex-1"
                        label={index ? `Product ${index + 1}` : "Product"}
                        value={line.productId}
                        required
                        onChange={(event) => change(line.key, { productId: event.target.value })}
                        hint={product && `${product.price.display} each, ${product.onHand} ${product.unit} in stock`}
                      >
                        <option value="" disabled>Choose</option>
                        {products.rows!.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                      </SelectField>
                      <AmountField wrap="w-20 shrink-0" label="Quantity" value={line.quantity} onValue={(quantity) => change(line.key, { quantity })} required />
                      {lines.length > 1 && <IconButton name="close" label={`Remove product ${index + 1}`} className="mt-[1.625rem]" onClick={() => setLines((current) => current.filter((item) => item.key !== line.key))} />}
                    </div>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
          <Button size="sm" variant="ghost" icon="plus" className="-ml-3 text-brand!" onClick={() => setLines((current) => [...current, { key: Math.max(...current.map((line) => line.key)) + 1, productId: "", quantity: "1" }])}>
            Add another product
          </Button>
        </div>
      )}
      <Segmented label="Payment" options={TERMS} value={terms} onChange={setTerms} className="w-full" />
      <SelectField
        label={terms === "full" ? "Customer (optional)" : "Customer"}
        value={customerId}
        required={terms !== "full"}
        onChange={(event) => setCustomerId(event.target.value)}
        hint={terms !== "full" && customers.rows?.length === 0 ? "Add the customer first, so the balance has an owner." : undefined}
      >
        <option value="">{terms === "full" ? "Walk-in" : "Choose who owes the balance"}</option>
        {customers.rows?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </SelectField>
      <div className="grid grid-cols-2 gap-3">
        {terms === "part" && <AmountField label={`Paid now (${session.currency})`} value={paid} onValue={setPaid} required />}
        {terms !== "credit" && <MethodField value={method} onValue={setMethod} />}
        <TextField label="Date" type="date" value={occurredOn} max={session.today} onChange={(event) => setOccurredOn(event.target.value)} required />
      </div>
    </EntrySheet>
  );
}
