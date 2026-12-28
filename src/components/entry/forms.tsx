"use client";

import { type ReactNode, useId, useState } from "react";
import { Icon } from "@/components/icons";
import { useUi } from "@/components/shell/ui-state";
import { Button } from "@/components/ui/button";
import { AmountField, SelectField, TextField } from "@/components/ui/field";
import { Sheet } from "@/components/ui/sheet";
import { useSubmit } from "./use-entry";

export interface EntryProps {
  open: boolean;
  close: () => void;
}

const CATEGORIES = ["rent", "utilities", "salaries", "transport", "supplies", "marketing", "maintenance", "taxes", "bank_charges", "other"];
export const sentence = (value: string) => (value.charAt(0).toUpperCase() + value.slice(1)).replaceAll("_", " ");

export function MethodField({ value, onValue, label = "Paid by" }: { value: string; onValue: (value: string) => void; label?: string }) {
  return (
    <SelectField label={label} value={value} onChange={(event) => onValue(event.target.value)}>
      {["cash", "transfer", "card", "other"].map((method) => <option key={method} value={method}>{sentence(method)}</option>)}
    </SelectField>
  );
}

export function EntrySheet({ open, close, title, description, submitLabel, busy, error, onSubmit, summary, children }: EntryProps & {
  title: string;
  description?: string;
  submitLabel: string;
  busy: boolean;
  error: string | null;
  onSubmit: () => void;
  summary?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && close()}
      title={title}
      description={description}
      footer={
        <>
          {error && (
            <p key={error} role="alert" className="mb-3 flex animate-[rise_300ms_var(--curve-out),nudge_360ms_120ms] gap-2 rounded-control bg-danger-soft px-3 py-2 text-sm text-danger">
              <Icon name="alert" className="mt-0.5 size-4" />
              <span className="whitespace-pre-line">{error}</span>
            </p>
          )}
          {summary}
          <Button type="submit" form={id} variant="primary" size="lg" busy={busy} className="w-full">{submitLabel}</Button>
        </>
      }
    >
      <form
        id={id}
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        {children}
      </form>
    </Sheet>
  );
}

export function ExpenseForm(props: EntryProps) {
  const { session } = useUi();
  const { submit, busy, error } = useSubmit("record_expense", props.close);
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("transport");
  const [method, setMethod] = useState("cash");
  const [occurredOn, setOccurredOn] = useState(session.today);
  return (
    <EntrySheet {...props} title="Add an expense" description="Running costs. Stock bought to resell belongs with purchases." submitLabel="Add expense" busy={busy} error={error} onSubmit={() => submit({ amount, description, category, method, occurredOn })}>
      <AmountField label={`Amount (${session.currency})`} value={amount} onValue={setAmount} placeholder="0.00" required className="h-14! text-2xl font-semibold tabular-nums" />
      <TextField label="What was it for?" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Delivery van fuel" required minLength={2} maxLength={200} />
      <div className="grid grid-cols-2 gap-3">
        <SelectField label="Category" value={category} onChange={(event) => setCategory(event.target.value)}>
          {CATEGORIES.map((item) => <option key={item} value={item}>{sentence(item)}</option>)}
        </SelectField>
        <MethodField value={method} onValue={setMethod} />
      </div>
      <TextField label="Date" type="date" value={occurredOn} max={session.today} onChange={(event) => setOccurredOn(event.target.value)} required />
    </EntrySheet>
  );
}

export function CustomerForm(props: EntryProps) {
  const { submit, busy, error } = useSubmit("create_customer", props.close);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  return (
    <EntrySheet {...props} title="Add a customer" submitLabel="Add customer" busy={busy} error={error} onSubmit={() => submit({ name, phone: phone || undefined, email: email || undefined })}>
      <TextField label="Name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} autoComplete="off" />
      <TextField label="Phone (optional)" type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} maxLength={40} autoComplete="off" />
      <TextField label="Email (optional)" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="off" />
    </EntrySheet>
  );
}

export function ProductForm(props: EntryProps) {
  const { session } = useUi();
  const { submit, busy, error } = useSubmit("create_product", props.close);
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("");
  const [salePrice, setSalePrice] = useState("");
  const [costPrice, setCostPrice] = useState("");
  const [openingStock, setOpeningStock] = useState("");
  const [reorderLevel, setReorderLevel] = useState("");
  return (
    <EntrySheet
      {...props}
      title="Add a product"
      submitLabel="Add product"
      busy={busy}
      error={error}
      onSubmit={() => submit({ name, unit: unit || undefined, salePrice, costPrice, openingStock: openingStock || undefined, reorderLevel: reorderLevel || undefined })}
    >
      <TextField label="Name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} placeholder="Rice 50kg" autoComplete="off" />
      <div className="grid grid-cols-2 gap-3">
        <AmountField label={`Sells at (${session.currency})`} value={salePrice} onValue={setSalePrice} required />
        <AmountField label={`Costs you (${session.currency})`} value={costPrice} onValue={setCostPrice} required />
      </div>
      <div className="grid grid-cols-3 gap-3">
        <TextField label="Unit" value={unit} onChange={(event) => setUnit(event.target.value)} placeholder="bag" maxLength={20} />
        <AmountField label="In stock" value={openingStock} onValue={setOpeningStock} placeholder="0" />
        <AmountField label="Reorder at" value={reorderLevel} onValue={setReorderLevel} placeholder="0" />
      </div>
    </EntrySheet>
  );
}

export function PaymentForm({ customer, ...props }: EntryProps & { customer: { id: string; name: string; owes: string } }) {
  const { session } = useUi();
  const { submit, busy, error } = useSubmit("record_customer_payment", props.close);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("transfer");
  return (
    <EntrySheet {...props} title={`Payment from ${customer.name}`} description={`Owes ${customer.owes} now.`} submitLabel="Record payment" busy={busy} error={error} onSubmit={() => submit({ customerId: customer.id, amount, method })}>
      <AmountField label={`Amount received (${session.currency})`} value={amount} onValue={setAmount} placeholder="0.00" required className="h-14! text-2xl font-semibold tabular-nums" />
      <MethodField value={method} onValue={setMethod} />
    </EntrySheet>
  );
}

export function CountForm({ product, ...props }: EntryProps & { product: { id: string; name: string; unit: string; onHand: string } }) {
  const { session } = useUi();
  const { submit, busy, error } = useSubmit("adjust_stock", props.close);
  const [countedQuantity, setCounted] = useState("");
  const [reason, setReason] = useState("");
  return (
    <EntrySheet
      {...props}
      title={`Count ${product.name}`}
      description={`Records show ${product.onHand} ${product.unit}.${session.isOwner ? "" : " The owner approves corrections."}`}
      submitLabel="Save count"
      busy={busy}
      error={error}
      onSubmit={() => submit({ productId: product.id, countedQuantity, reason })}
    >
      <AmountField label={`Counted on the shelf (${product.unit})`} value={countedQuantity} onValue={setCounted} placeholder={product.onHand} required className="h-14! text-2xl font-semibold tabular-nums" />
      <TextField label="Why is it different?" value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Damaged, expired, miscounted" required minLength={3} maxLength={300} />
    </EntrySheet>
  );
}
