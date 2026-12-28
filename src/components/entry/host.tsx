"use client";

import { useState } from "react";
import { UploadForm } from "@/components/documents/upload";
import { type Entry, useUi } from "@/components/shell/ui-state";
import { AccountForm, CaseForm, ConfirmForm, CountForm, EditCustomerForm, EditSupplierForm, ExpenseForm, LossForm, PaymentForm, PersonForm, ReminderForm, TransferForm } from "./forms";
import { InvoiceForm, OrderForm, ReceiveOrderForm } from "./order-form";
import { ProductForm } from "./product-form";
import { QuotationForm } from "./quotation-form";
import { ReceiveForm } from "./receive-form";
import { ReturnForm } from "./return-form";
import { SaleForm } from "./sale-form";

/** Renders whichever entry sheet is open. The last one stays mounted so it can animate out. */
export function EntryHost() {
  const { entry, openEntry } = useUi();
  const [shown, setShown] = useState<{ entry: Entry; id: number } | null>(null);
  if (entry && entry !== shown?.entry) setShown({ entry, id: (shown?.id ?? 0) + 1 });
  if (!shown) return null;
  const props = { open: entry !== null, close: () => openEntry(null) };
  const { id: key, entry: item } = shown;
  switch (item.kind) {
    case "sale":
      return <SaleForm key={key} customer={item.customer} {...props} />;
    case "expense":
      return <ExpenseForm key={key} {...props} />;
    case "customer":
    case "supplier":
      return <PersonForm key={key} kind={item.kind} {...props} />;
    case "product":
      return <ProductForm key={key} product={item.product} {...props} />;
    case "payment":
    case "sale_payment":
    case "pay_supplier":
      return <PaymentForm key={key} entry={item} {...props} />;
    case "return":
      return <ReturnForm key={key} saleId={item.saleId} {...props} />;
    case "receive":
      return <ReceiveForm key={key} product={item.product} {...props} />;
    case "count":
      return <CountForm key={key} product={item.product} {...props} />;
    case "loss":
      return <LossForm key={key} product={item.product} {...props} />;
    case "transfer":
      return <TransferForm key={key} {...props} />;
    case "account":
      return <AccountForm key={key} account={item.account} {...props} />;
    case "confirm":
      return <ConfirmForm key={key} entry={item} {...props} />;
    case "edit_customer":
      return <EditCustomerForm key={key} customer={item.customer} {...props} />;
    case "edit_supplier":
      return <EditSupplierForm key={key} supplier={item.supplier} {...props} />;
    case "quotation":
      return <QuotationForm key={key} entry={item} {...props} />;
    case "order":
      return <OrderForm key={key} entry={item} {...props} />;
    case "receive_order":
      return <ReceiveOrderForm key={key} entry={item} {...props} />;
    case "supplier_invoice":
      return <InvoiceForm key={key} purchase={item.purchase} prefill={item.prefill} {...props} />;
    case "upload":
      return <UploadForm key={key} entry={item} {...props} />;
    case "customer_case":
      return <CaseForm key={key} customer={item.customer} {...props} />;
    case "reminder":
      return <ReminderForm key={key} prefill={item.prefill} {...props} />;
  }
}
