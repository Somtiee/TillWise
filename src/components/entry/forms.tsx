"use client";

import { useState } from "react";
import { type Entry, type ProductRef, useUi } from "@/components/shell/ui-state";
import { AmountField, SelectField, TextField } from "@/components/ui/field";
import { Segmented } from "@/components/ui/segmented";
import { BIG, type EntryProps, EntrySheet, MoneyFields, More, Notice } from "./parts";
import { useList, useSubmit } from "./use-entry";

export function ExpenseForm(props: EntryProps) {
  const { session } = useUi();
  const { submit, busy, error } = useSubmit("record_expense", props.close, ({ expenseId }) => (session.isManager ? `/transactions/expense/${expenseId}` : "/transactions"));
  const categories = useList<{ id: string; name: string }>("list_expense_categories");
  const suppliers = useList<{ id: string; name: string }>(session.isManager ? "list_suppliers" : null, { limit: 100 });
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("");
  const [method, setMethod] = useState("cash");
  const [accountId, setAccount] = useState("");
  const [occurredOn, setOccurredOn] = useState(session.today);
  const [supplierId, setSupplier] = useState("");
  const [documentRef, setDocumentRef] = useState("");
  const [notes, setNotes] = useState("");
  const chosen = categories.rows?.find((item) => item.id === category);
  return (
    <EntrySheet
      {...props}
      title="Add an expense"
      description={session.isManager ? "Running costs. For goods you will sell, use Receive stock." : "Running costs, not goods you will sell."}
      submitLabel="Add expense"
      busy={busy}
      disabled={!category}
      error={error ?? categories.error}
      onSubmit={() =>
        submit({
          amount,
          category,
          description: description.trim() || chosen!.name,
          method,
          accountId: accountId || undefined,
          occurredOn,
          supplierId: supplierId || undefined,
          documentRef: documentRef || undefined,
          notes: notes || undefined,
        })
      }
    >
      <AmountField label={`Amount (${session.currency})`} value={amount} onValue={setAmount} placeholder="0.00" required className={BIG} autoFocus />
      <fieldset>
        <legend className="mb-1.5 text-sm font-semibold">What was it for?</legend>
        <div className="flex min-h-24 flex-wrap content-start gap-2">
          {categories.rows?.map((item) => (
            <label key={item.id} className="press flex h-9 cursor-pointer items-center rounded-control border border-line px-3 text-sm font-medium hover:border-line-strong has-checked:border-brand has-checked:bg-brand-soft has-checked:text-brand has-focus-visible:outline-2 has-focus-visible:outline-brand pointer-coarse:h-11">
              <input type="radio" name="category" value={item.id} checked={category === item.id} onChange={() => setCategory(item.id)} className="sr-only" />
              {item.name}
            </label>
          ))}
        </div>
      </fieldset>
      <TextField label="Description (optional)" value={description} onChange={(event) => setDescription(event.target.value)} placeholder={chosen ? chosen.name : "Delivery van fuel"} minLength={2} maxLength={200} />
      <MoneyFields accountLabel="From" method={method} onMethod={setMethod} accountId={accountId} onAccount={setAccount} />
      <More label="Date, receipt number and notes">
        <div className="grid grid-cols-2 gap-3">
          <TextField label="Date" type="date" value={occurredOn} max={session.today} onChange={(event) => setOccurredOn(event.target.value)} required />
          <TextField label="Receipt or bill number" value={documentRef} onChange={(event) => setDocumentRef(event.target.value)} maxLength={60} autoComplete="off" />
        </div>
        {!!suppliers.rows?.length && (
          <SelectField label="Paid to" value={supplierId} onChange={(event) => setSupplier(event.target.value)}>
            <option value="">Not recorded</option>
            {suppliers.rows.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </SelectField>
        )}
        <TextField label="Notes" value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={300} autoComplete="off" />
      </More>
    </EntrySheet>
  );
}

export function PersonForm({ kind, ...props }: EntryProps & { kind: "customer" | "supplier" }) {
  const { submit, busy, error } = useSubmit(`create_${kind}`, props.close);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  return (
    <EntrySheet {...props} title={`Add a ${kind}`} submitLabel={`Add ${kind}`} busy={busy} error={error} onSubmit={() => submit({ name, phone: phone || undefined, email: email || undefined })}>
      <TextField label="Name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} autoComplete="off" />
      <TextField label="Phone (optional)" type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} maxLength={40} autoComplete="off" />
      <TextField label="Email (optional)" type="email" value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="off" />
    </EntrySheet>
  );
}

/** Money for a sale, from a customer or to a supplier: one form, because the person filling it in does the same thing. */
export function PaymentForm({ entry, ...props }: EntryProps & { entry: Extract<Entry, { kind: "payment" | "sale_payment" | "pay_supplier" }> }) {
  const { session } = useUi();
  const what =
    entry.kind === "payment"
      ? { command: "record_customer_payment", about: { customerId: entry.customer.id }, title: `Payment from ${entry.customer.name}`, note: `Owes ${entry.customer.owes} now. Their oldest unpaid sales are cleared first.`, account: "Into" }
      : entry.kind === "sale_payment"
        ? { command: "record_sale_payment", about: { saleId: entry.sale.id }, title: `Payment for sale ${entry.sale.number}`, note: `${entry.sale.owed} is still owed on it.`, account: "Into" }
        : { command: "pay_supplier", about: { supplierId: entry.supplier.id }, title: `Pay ${entry.supplier.name}`, note: `You owe ${entry.supplier.owed} now. The stock was already counted, so this is not an expense.`, account: "From" };
  const { submit, busy, error } = useSubmit(what.command, props.close);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("transfer");
  const [accountId, setAccount] = useState("");
  const [occurredOn, setOccurredOn] = useState(session.today);
  const [reference, setReference] = useState("");
  return (
    <EntrySheet {...props} title={what.title} description={what.note} submitLabel="Record payment" busy={busy} error={error} onSubmit={() => submit({ ...what.about, amount, method, accountId: accountId || undefined, occurredOn, reference: reference || undefined })}>
      <AmountField label={`Amount (${session.currency})`} value={amount} onValue={setAmount} placeholder="0.00" required className={BIG} autoFocus />
      <MoneyFields accountLabel={what.account} method={method} onMethod={setMethod} accountId={accountId} onAccount={setAccount} />
      <div className="grid grid-cols-2 gap-3">
        <TextField label="Date" type="date" value={occurredOn} max={session.today} onChange={(event) => setOccurredOn(event.target.value)} required />
        <TextField label="Bank or POS reference" value={reference} onChange={(event) => setReference(event.target.value)} maxLength={60} autoComplete="off" />
      </div>
    </EntrySheet>
  );
}

const ownerNote = (isOwner: boolean, what: string) => (isOwner ? "" : ` The owner approves ${what}.`);

export function CountForm({ product, ...props }: EntryProps & { product: ProductRef }) {
  const { session } = useUi();
  const { submit, busy, error } = useSubmit("adjust_stock", props.close);
  const [countedQuantity, setCounted] = useState("");
  const [reason, setReason] = useState("");
  return (
    <EntrySheet
      {...props}
      title={`Count ${product.name}`}
      description={`Records show ${product.onHand} ${product.unit}.${ownerNote(session.isOwner, "corrections")}`}
      submitLabel="Save count"
      busy={busy}
      error={error}
      onSubmit={() => submit({ productId: product.id, countedQuantity, reason })}
    >
      <AmountField label={`Counted on the shelf (${product.unit})`} value={countedQuantity} onValue={setCounted} placeholder={product.onHand} required className={BIG} autoFocus />
      <TextField label="Why is it different?" value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Miscounted, sale not recorded" required minLength={3} maxLength={300} hint="For goods that are damaged, expired or stolen, write them off instead." />
    </EntrySheet>
  );
}

export function LossForm({ product, ...props }: EntryProps & { product: ProductRef }) {
  const { session } = useUi();
  const { submit, busy, error } = useSubmit("record_stock_loss", props.close);
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");
  const [occurredOn, setOccurredOn] = useState(session.today);
  return (
    <EntrySheet
      {...props}
      title={`Write off ${product.name}`}
      description={`${product.onHand} ${product.unit} in stock. What it cost comes off your profit.${ownerNote(session.isOwner, "write-offs")}`}
      submitLabel="Write off"
      busy={busy}
      error={error}
      onSubmit={() => submit({ productId: product.id, quantity, reason, occurredOn })}
    >
      <AmountField label={`Damaged or lost (${product.unit})`} value={quantity} onValue={setQuantity} placeholder="0" required className={BIG} autoFocus />
      <TextField label="What happened?" value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Expired, torn bag, stolen" required minLength={3} maxLength={300} />
      <TextField label="Date" type="date" value={occurredOn} max={session.today} onChange={(event) => setOccurredOn(event.target.value)} required />
    </EntrySheet>
  );
}

export function TransferForm(props: EntryProps) {
  const { session } = useUi();
  const accounts = useList<{ id: string; name: string; balance: { display: string } }>("list_accounts");
  const { submit, busy, error } = useSubmit("transfer_money", props.close);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [occurredOn, setOccurredOn] = useState(session.today);
  const [note, setNote] = useState("");
  const rows = accounts.rows ?? [];
  const fromId = from || rows[0]?.id || "";
  const toId = to || rows.find((account) => account.id !== fromId)?.id || "";
  const pick = (label: string, value: string, change: (value: string) => void) => (
    <SelectField label={label} value={value} onChange={(event) => change(event.target.value)} hint={rows.find((account) => account.id === value) && `Holds ${rows.find((account) => account.id === value)!.balance.display}`}>
      {rows.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
    </SelectField>
  );
  return (
    <EntrySheet {...props} title="Move money" description="Between your own accounts, such as paying cash into the bank. It is not income and not an expense." submitLabel="Record transfer" busy={busy} disabled={fromId === toId} error={error ?? accounts.error} onSubmit={() => submit({ fromAccountId: fromId, toAccountId: toId, amount, occurredOn, note: note || undefined })}>
      <AmountField label={`Amount (${session.currency})`} value={amount} onValue={setAmount} placeholder="0.00" required className={BIG} autoFocus />
      <div className="grid grid-cols-2 gap-3">
        {pick("From", fromId, setFrom)}
        {pick("To", toId, setTo)}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <TextField label="Date" type="date" value={occurredOn} max={session.today} onChange={(event) => setOccurredOn(event.target.value)} required />
        <TextField label="Note (optional)" value={note} onChange={(event) => setNote(event.target.value)} maxLength={300} autoComplete="off" />
      </div>
    </EntrySheet>
  );
}

export function AccountForm({ account, ...props }: EntryProps & { account?: Extract<Entry, { kind: "account" }>["account"] }) {
  const { session } = useUi();
  const { submit, busy, error } = useSubmit(account ? "update_account" : "create_account", props.close);
  const [name, setName] = useState(account?.name ?? "");
  const [kind, setKind] = useState<"cash" | "bank">("bank");
  const [openingBalance, setOpening] = useState(account?.openingBalance ?? "");
  const changedOpening = openingBalance !== (account?.openingBalance ?? "") && Number(openingBalance || 0) !== Number(account?.openingBalance ?? 0);
  return (
    <EntrySheet
      {...props}
      title={account ? `Edit ${account.name}` : "Add an account"}
      submitLabel={account ? "Save changes" : "Add account"}
      busy={busy}
      error={error}
      onSubmit={() =>
        account
          ? submit({ accountId: account.id, name: name !== account.name ? name : undefined, openingBalance: changedOpening ? openingBalance || "0" : undefined })
          : submit({ name, kind, openingBalance: openingBalance || undefined })
      }
    >
      {!account && <Segmented label="Kind of account" options={[{ value: "bank", label: "Bank or wallet" }, { value: "cash", label: "Cash box" }]} value={kind} onChange={setKind} className="w-full" />}
      <TextField label="Name" value={name} onChange={(event) => setName(event.target.value)} placeholder={kind === "cash" ? "Shop till" : "GTBank current"} required maxLength={120} autoComplete="off" />
      <AmountField label={`Opening balance (${session.currency})`} value={openingBalance} onValue={setOpening} placeholder="0.00" hint="What it held before the first entry you recorded here." />
      {changedOpening && !session.isOwner && <Notice tone="brand">An opening balance waits for the owner's approval.</Notice>}
    </EntrySheet>
  );
}

/** One command that needs only a reason, a name or a yes. Says what will happen before it does. */
export function ConfirmForm({ entry, ...props }: EntryProps & { entry: Extract<Entry, { kind: "confirm" }> }) {
  const { submit, busy, error } = useSubmit(entry.command, props.close);
  const [text, setText] = useState(entry.ask?.value ?? "");
  return (
    <EntrySheet {...props} title={entry.title} description={entry.note} submitLabel={entry.label} busy={busy} danger={entry.danger} error={error} onSubmit={() => submit({ ...entry.input, ...(entry.ask && { [entry.ask.field]: text }) })}>
      {entry.ask && (
        <TextField label={entry.ask.label} value={text} onChange={(event) => setText(event.target.value)} placeholder={entry.ask.placeholder} required minLength={entry.ask.field === "reason" ? 3 : 1} maxLength={entry.ask.field === "reason" ? 300 : 40} autoFocus autoComplete="off" />
      )}
    </EntrySheet>
  );
}

export function EditCustomerForm({ customer, ...props }: EntryProps & { customer: Extract<Entry, { kind: "edit_customer" }>["customer"] }) {
  const { submit, busy, error } = useSubmit("update_customer", props.close);
  const [name, setName] = useState(customer.name);
  const [phone, setPhone] = useState(customer.phone ?? "");
  const [email, setEmail] = useState(customer.email ?? "");
  const [contactPerson, setContactPerson] = useState(customer.contactPerson ?? "");
  const [address, setAddress] = useState(customer.address ?? "");
  const [category, setCategory] = useState(customer.category ?? "");
  const [tagsText, setTagsText] = useState((customer.tags ?? []).join(", "));
  const [termsDays, setTermsDays] = useState(String(customer.termsDays ?? 0));
  const [status, setStatus] = useState<"active" | "inactive">(customer.status ?? "active");
  const [notes, setNotes] = useState(customer.notes ?? "");
  const tags = tagsText.split(",").map((t) => t.trim()).filter(Boolean);
  return (
    <EntrySheet {...props} title="Edit customer" submitLabel="Save changes" busy={busy} error={error}
      onSubmit={() => submit({
        customerId: customer.id,
        name: name !== customer.name ? name : undefined,
        phone: phone !== (customer.phone ?? "") ? phone : undefined,
        email: email !== (customer.email ?? "") ? email : undefined,
        contactPerson: contactPerson !== (customer.contactPerson ?? "") ? contactPerson : undefined,
        address: address !== (customer.address ?? "") ? address : undefined,
        category: category !== (customer.category ?? "") ? category : undefined,
        tags: tags.join(",") !== (customer.tags ?? []).join(",") ? tags : undefined,
        termsDays: Number(termsDays) !== (customer.termsDays ?? 0) ? Number(termsDays) : undefined,
        status: status !== (customer.status ?? "active") ? status : undefined,
        notes: notes !== (customer.notes ?? "") ? notes : undefined,
      })}
    >
      <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
      <div className="grid grid-cols-2 gap-3">
        <TextField label="Phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} />
        <TextField label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <TextField label="Contact person" value={contactPerson} onChange={(e) => setContactPerson(e.target.value)} maxLength={120} />
      <TextField label="Address" value={address} onChange={(e) => setAddress(e.target.value)} maxLength={300} />
      <div className="grid grid-cols-2 gap-3">
        <TextField label="Category" value={category} onChange={(e) => setCategory(e.target.value)} maxLength={60} placeholder="e.g. Retail" />
        <TextField label="Payment terms (days)" type="number" min={0} max={365} value={termsDays} onChange={(e) => setTermsDays(e.target.value)} />
      </div>
      <TextField label="Tags (comma separated)" value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder="loyal, wholesale" />
      <Segmented label="Status" options={[{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }]} value={status} onChange={setStatus} className="w-full" />
      <TextField label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
    </EntrySheet>
  );
}

export function EditSupplierForm({ supplier, ...props }: EntryProps & { supplier: Extract<Entry, { kind: "edit_supplier" }>["supplier"] }) {
  const { submit, busy, error } = useSubmit("update_supplier", props.close);
  const [name, setName] = useState(supplier.name);
  const [phone, setPhone] = useState(supplier.phone ?? "");
  const [email, setEmail] = useState(supplier.email ?? "");
  const [contactPerson, setContactPerson] = useState(supplier.contactPerson ?? "");
  const [address, setAddress] = useState(supplier.address ?? "");
  const [category, setCategory] = useState(supplier.category ?? "");
  const [paymentTerms, setTerms] = useState(supplier.paymentTerms ?? "");
  const [status, setStatus] = useState<"active" | "inactive">(supplier.status ?? "active");
  const [notes, setNotes] = useState(supplier.notes ?? "");
  return (
    <EntrySheet {...props} title="Edit supplier" submitLabel="Save changes" busy={busy} error={error}
      onSubmit={() => submit({
        supplierId: supplier.id,
        name: name !== supplier.name ? name : undefined,
        phone: phone !== (supplier.phone ?? "") ? phone : undefined,
        email: email !== (supplier.email ?? "") ? email : undefined,
        contactPerson: contactPerson !== (supplier.contactPerson ?? "") ? contactPerson : undefined,
        address: address !== (supplier.address ?? "") ? address : undefined,
        category: category !== (supplier.category ?? "") ? category : undefined,
        paymentTerms: paymentTerms !== (supplier.paymentTerms ?? "") ? paymentTerms : undefined,
        status: status !== (supplier.status ?? "active") ? status : undefined,
        notes: notes !== (supplier.notes ?? "") ? notes : undefined,
      })}
    >
      <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
      <div className="grid grid-cols-2 gap-3">
        <TextField label="Phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} />
        <TextField label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <TextField label="Contact person" value={contactPerson} onChange={(e) => setContactPerson(e.target.value)} maxLength={120} />
      <TextField label="Address" value={address} onChange={(e) => setAddress(e.target.value)} maxLength={300} />
      <div className="grid grid-cols-2 gap-3">
        <TextField label="Category" value={category} onChange={(e) => setCategory(e.target.value)} maxLength={60} placeholder="e.g. Rice mill" />
        <TextField label="Payment terms" value={paymentTerms} onChange={(e) => setTerms(e.target.value)} maxLength={120} placeholder="Net 30" />
      </div>
      <Segmented label="Status" options={[{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }]} value={status} onChange={setStatus} className="w-full" />
      <TextField label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
    </EntrySheet>
  );
}

export function ReminderForm({ prefill, ...props }: EntryProps & { prefill?: Extract<Entry, { kind: "reminder" }>["prefill"] }) {
  const { session } = useUi();
  const { submit, busy, error } = useSubmit("create_reminder", props.close);
  const [title, setTitle] = useState(prefill?.title ?? "");
  const [dueOn, setDueOn] = useState(session.today);
  const [kind, setKind] = useState<"follow_up" | "overdue_receivable" | "supplier_payable" | "delivery" | "approval" | "generic">(prefill?.kind ?? (prefill?.customerId ? "follow_up" : prefill?.supplierId ? "supplier_payable" : "generic"));
  const [note, setNote] = useState("");
  return (
    <EntrySheet {...props} title="Add a reminder" submitLabel="Add reminder" busy={busy} error={error}
      onSubmit={() => submit({
        title: title.trim(),
        kind,
        dueOn,
        note: note || undefined,
        customerId: prefill?.customerId,
        supplierId: prefill?.supplierId,
        saleId: prefill?.saleId,
        purchaseId: prefill?.purchaseId,
        orderId: prefill?.orderId,
      })}
    >
      <TextField label="What to remember" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={120} autoFocus placeholder="Call Ada about last week's bag" />
      <TextField label="Due" type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} required />
      <SelectField label="Kind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
        <option value="generic">General</option>
        <option value="follow_up">Follow-up</option>
        <option value="overdue_receivable">Overdue customer payment</option>
        <option value="supplier_payable">Supplier bill coming due</option>
        <option value="delivery">Expected delivery</option>
        <option value="approval">Waiting for approval</option>
      </SelectField>
      <TextField label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
    </EntrySheet>
  );
}

export function CaseForm({ customer, ...props }: EntryProps & { customer: { id: string; name: string } }) {
  const { submit, busy, error } = useSubmit("record_customer_case", props.close);
  const [kind, setKind] = useState<"enquiry" | "complaint">("enquiry");
  const [subject, setSubject] = useState("");
  const [details, setDetails] = useState("");
  return (
    <EntrySheet {...props} title={`Something from ${customer.name}`} description="Keep what they asked or complained about, so somebody follows it up. Nothing is sent to them." submitLabel="Save" busy={busy} error={error} onSubmit={() => submit({ customerId: customer.id, kind, subject, details: details || undefined })}>
      <Segmented label="Kind" options={[{ value: "enquiry", label: "Enquiry" }, { value: "complaint", label: "Complaint" }]} value={kind} onChange={setKind} className="w-full" />
      <TextField label="In a few words" value={subject} onChange={(event) => setSubject(event.target.value)} required maxLength={120} autoFocus autoComplete="off" placeholder={kind === "enquiry" ? "Price for 20 bags of rice" : "Two bottles were leaking"} />
      <TextField label="Details (optional)" value={details} onChange={(event) => setDetails(event.target.value)} maxLength={1000} autoComplete="off" />
    </EntrySheet>
  );
}
