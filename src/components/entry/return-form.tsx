"use client";

import { useState } from "react";
import { useUi } from "@/components/shell/ui-state";
import { AmountField, TextField } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/states";
import { type Money, parseQuantity } from "@/core/money";
import { Check, type EntryProps, EntrySheet, MoneyFields, Notice } from "./parts";
import { useQuery, useSubmit } from "./use-entry";

interface Sale {
  number: number;
  customer: { name: string } | null;
  paid: Money;
  items: { id: string; name: string; unit: string; returnable: string; unitPrice: Money }[];
}

export function ReturnForm({ saleId, ...props }: EntryProps & { saleId: string }) {
  const { session } = useUi();
  const { data: sale, error: failed } = useQuery<Sale>("get_sale", { saleId });
  const { submit, busy, error } = useSubmit("return_sale", props.close);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [kept, setKept] = useState<Record<string, boolean>>({});
  const [reason, setReason] = useState("");
  const [method, setMethod] = useState("cash");
  const [accountId, setAccount] = useState("");
  const open = sale?.items.filter((item) => item.returnable !== "0") ?? [];
  const items = open.filter((item) => Number(quantities[item.id]) > 0);
  const tooMany = items.some((item) => !/^\d{1,9}(\.\d{1,3})?$/.test(quantities[item.id]!) || parseQuantity(quantities[item.id]!) > parseQuantity(item.returnable));
  return (
    <EntrySheet
      {...props}
      title={sale ? `Goods back from sale ${sale.number}` : "Goods back"}
      description="The refund is worked out from what was really paid, after any discount."
      submitLabel="Record return"
      busy={busy}
      disabled={!items.length || tooMany}
      error={error ?? failed}
      onSubmit={() =>
        submit({
          saleId,
          items: items.map((item) => ({ saleItemId: item.id, quantity: quantities[item.id], restock: !kept[item.id] })),
          reason,
          refund: { method, accountId: accountId || undefined },
        })
      }
    >
      {!sale && !failed && <Skeleton className="h-28" />}
      {sale && !open.length && <Notice>Everything on this sale has already come back.</Notice>}
      <ul className="divide-y divide-line">
        {open.map((item) => (
          <li key={item.id} className="py-3 first:pt-0">
            <div className="flex items-end justify-between gap-3">
              <div className="min-w-0 pb-1">
                <p className="font-semibold break-words">{item.name}</p>
                <p className="text-sm text-muted">{item.returnable} {item.unit} at {item.unitPrice.display}</p>
              </div>
              <AmountField wrap="w-28 shrink-0" label="Coming back" value={quantities[item.id] ?? ""} placeholder="0" onValue={(value) => setQuantities({ ...quantities, [item.id]: value })} />
            </div>
            {Number(quantities[item.id]) > 0 && <Check checked={!kept[item.id]} onChange={(sellable) => setKept({ ...kept, [item.id]: !sellable })}>Can be sold again, so put it back in stock</Check>}
          </li>
        ))}
      </ul>
      {tooMany && <p className="text-sm text-danger">That is more than was sold.</p>}
      <TextField label="Why did it come back?" value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Damaged, wrong item, changed mind" required minLength={3} maxLength={300} />
      {sale && sale.paid.minor > 0 && <MoneyFields label="Refund by" accountLabel="From" method={method} onMethod={setMethod} accountId={accountId} onAccount={setAccount} />}
      {!session.isOwner && <Notice tone="brand">The owner approves returns before stock or money moves.</Notice>}
    </EntrySheet>
  );
}
