"use client";

import { createContext, type ReactNode, useContext, useMemo, useState } from "react";
import type { LinkType } from "@/documents/categories";

/** What a form about a product needs to know about it. */
export interface ProductRef {
  id: string;
  name: string;
  unit: string;
  onHand: string;
}

export interface ProductDetails extends ProductRef {
  sku: string | null;
  barcode: string | null;
  categoryId: string | null;
  description: string | null;
  reorderLevel: string;
  imageId: string | null;
  /** Plain decimals, ready for a form field. */
  salePrice: string;
  costPrice: string;
}

/** A quotation turned into order lines, and what could not be turned. */
export interface OrderPrefill {
  items: { productId: string; quantity: string; unitCost: string }[];
  left?: string[];
  deliveryFee?: string;
  paymentTerms?: string | null;
}

export type Entry =
  | { kind: "sale"; customer?: { id: string; name: string } }
  | { kind: "expense" }
  | { kind: "customer" }
  | { kind: "supplier" }
  | { kind: "product"; product?: ProductDetails }
  | { kind: "payment"; customer: { id: string; name: string; owes: string } }
  | { kind: "sale_payment"; sale: { id: string; number: number; owed: string } }
  | { kind: "pay_supplier"; supplier: { id: string; name: string; owed: string } }
  | { kind: "return"; saleId: string }
  | { kind: "receive"; product?: ProductRef }
  | { kind: "count"; product: ProductRef }
  | { kind: "loss"; product: ProductRef }
  | { kind: "transfer" }
  | { kind: "account"; account?: { id: string; name: string; openingBalance: string; closed: boolean } }
  | { kind: "edit_customer"; customer: { id: string; name: string; phone?: string | null; email?: string | null; contactPerson?: string | null; address?: string | null; category?: string | null; tags?: string[]; termsDays?: number; status?: "active" | "inactive"; notes?: string | null } }
  | { kind: "edit_supplier"; supplier: { id: string; name: string; phone?: string | null; email?: string | null; contactPerson?: string | null; address?: string | null; category?: string | null; paymentTerms?: string | null; status?: "active" | "inactive"; notes?: string | null } }
  | { kind: "quotation"; supplier?: { id: string; name: string } }
  | { kind: "order"; supplier?: { id: string; name: string }; quotationId?: string; prefill?: OrderPrefill }
  | { kind: "receive_order"; orderId: string; orderNumber: number; supplier: { id: string; name: string }; items: { productId: string; name: string; unit: string; outstanding: string; unitCost: string; unitCostMinor: number }[] }
  | { kind: "supplier_invoice"; purchase: { id: string; number: number; reference: string | null; dueOn: string | null; totalMinor: number }; prefill?: { reference?: string; invoicedOn?: string; dueOn?: string; total?: string } }
  | { kind: "customer_case"; customer: { id: string; name: string } }
  | { kind: "reminder"; prefill?: { title?: string; customerId?: string; supplierId?: string; saleId?: string; purchaseId?: string; orderId?: string; kind?: "follow_up" | "overdue_receivable" | "supplier_payable" | "delivery" | "approval" | "generic" } }
  /** Files, and what they belong to when they were added from a record's own page. */
  | { kind: "upload"; files?: File[]; category?: string; supplierId?: string; customerId?: string; link?: { type: LinkType; id: string; label: string } }
  /** Any one command that only needs a reason, a name or a yes. */
  | { kind: "confirm"; command: string; input: Record<string, unknown>; title: string; note: string; label: string; ask?: { field: "reason" | "name"; label: string; placeholder?: string; value?: string }; danger?: boolean };

export interface Session {
  businessId: string;
  businessName: string;
  currency: string;
  /** Today's date where the business trades. */
  today: string;
  isDemo: boolean;
  isOwner: boolean;
  isManager: boolean;
}

type Layer = "nav" | "actions" | "search" | "copilot" | null;

interface UiState {
  session: Session;
  /** Only one layer is open at a time, so sheets never stack up on a phone. */
  layer: Layer;
  setLayer: (layer: Layer) => void;
  entry: Entry | null;
  openEntry: (entry: Entry | null) => void;
}

const Context = createContext<UiState | null>(null);

export function UiProvider({ session, children }: { session: Session; children: ReactNode }) {
  const [layer, setLayer] = useState<Layer>(null);
  const [entry, setEntry] = useState<Entry | null>(null);
  const value = useMemo<UiState>(
    () => ({
      session,
      layer,
      setLayer,
      entry,
      openEntry(next) {
        if (next) setLayer((current) => (current === "copilot" ? current : null));
        setEntry(next);
      },
    }),
    [session, layer, entry],
  );
  return <Context value={value}>{children}</Context>;
}

export function useUi(): UiState {
  const state = useContext(Context);
  if (!state) throw new Error("useUi needs UiProvider");
  return state;
}
