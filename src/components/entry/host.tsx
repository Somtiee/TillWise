"use client";

import { useState } from "react";
import { type Entry, useUi } from "@/components/shell/ui-state";
import { CountForm, CustomerForm, ExpenseForm, PaymentForm, ProductForm } from "./forms";
import { SaleForm } from "./sale-form";

/** Renders whichever entry sheet is open. The last one stays mounted so it can animate out. */
export function EntryHost() {
  const { entry, openEntry } = useUi();
  const [shown, setShown] = useState<{ entry: Entry; id: number } | null>(null);
  if (entry && entry !== shown?.entry) setShown({ entry, id: (shown?.id ?? 0) + 1 });
  if (!shown) return null;
  const props = { open: entry !== null, close: () => openEntry(null) };
  switch (shown.entry.kind) {
    case "sale":
      return <SaleForm key={shown.id} {...props} />;
    case "expense":
      return <ExpenseForm key={shown.id} {...props} />;
    case "customer":
      return <CustomerForm key={shown.id} {...props} />;
    case "product":
      return <ProductForm key={shown.id} {...props} />;
    case "payment":
      return <PaymentForm key={shown.id} customer={shown.entry.customer} {...props} />;
    case "count":
      return <CountForm key={shown.id} product={shown.entry.product} {...props} />;
  }
}
