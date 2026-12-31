/**
 * What each member may do inside their role. The role is the ceiling: the operation's own `minRole` is always checked
 * first. An ability narrows it for one person, and the owner decides. The one ability nobody has until the owner gives
 * it is deciding other people's requests. Every check is made in src/core/operations.ts, for screens and copilot alike.
 */
import type { Ctx } from "./context";
import { hasRole, type Role } from "./roles";

interface AbilitySpec {
  label: string;
  note: string;
  /** The lowest role that can hold it at all. */
  role: Exclude<Role, "owner">;
  /** Whether a member with that role has it unless the owner says otherwise. */
  usual: boolean;
  /** Registered queries and commands that need it. */
  operations: readonly string[];
}

export const ABILITIES = {
  record_sales: { label: "Record sales", note: "Sales, saved baskets and returned goods", role: "staff", usual: true, operations: ["record_sale", "save_sale_draft", "discard_sale_draft", "return_sale"] },
  take_payments: { label: "Take payments", note: "Money customers pay on what they owe", role: "staff", usual: true, operations: ["record_customer_payment", "record_sale_payment"] },
  record_expenses: { label: "Record expenses", note: "Running costs. Large ones still wait for approval", role: "staff", usual: true, operations: ["record_expense"] },
  count_stock: { label: "Correct stock", note: "Counts and losses. They still wait for approval", role: "staff", usual: true, operations: ["adjust_stock", "record_stock_loss"] },
  undo_records: { label: "Ask to undo records", note: "Voiding a sale, payment or expense. It still waits for approval", role: "staff", usual: true, operations: ["void_sale", "void_expense", "void_payment", "void_return", "reverse_stock_loss", "void_purchase", "void_transfer"] },
  see_finances: {
    label: "See finances", note: "Profit, costs, account balances, expenses and money reports", role: "manager", usual: true,
    operations: ["business_summary", "daily_totals", "compare_periods", "product_performance", "slow_products", "list_expenses", "create_account", "update_account", "transfer_money"],
  },
  manage_products: { label: "Manage products", note: "Adding products and changing prices", role: "manager", usual: true, operations: ["create_product", "update_product", "update_products", "save_product_category", "set_product_image"] },
  manage_suppliers: {
    label: "Suppliers and deliveries", note: "Suppliers, quotations, orders and goods received", role: "manager", usual: true,
    operations: [
      "receive_stock", "list_suppliers", "create_supplier", "update_supplier", "get_supplier", "list_purchases", "get_purchase", "supplier_payables", "supplier_timeline", "record_supplier_invoice",
      "list_quotations", "get_quotation", "save_quotation", "compare_quotations", "update_quotation_status", "quotation_price_history", "last_prices_paid", "compare_uploaded_quotations", "find_supplier_invoice",
      "list_purchase_orders", "get_purchase_order", "create_purchase_order", "approve_purchase_order", "send_purchase_order", "close_purchase_order", "void_purchase_order",
    ],
  },
  pay_suppliers: { label: "Pay suppliers", note: "Recording money paid to suppliers", role: "manager", usual: true, operations: ["pay_supplier"] },
  import_records: { label: "Import records", note: "Bringing in a spreadsheet of products, customers or sales", role: "manager", usual: true, operations: ["list_imports", "get_import", "create_import", "update_import", "run_import", "discard_import"] },
  /** Asked for by decideApproval, not by an operation: no operation decides an approval. */
  approve_requests: { label: "Approve requests", note: "Decide requests from others that would wait for the owner. Never their own", role: "staff", usual: false, operations: [] },
} as const satisfies Record<string, AbilitySpec>;

export type Ability = keyof typeof ABILITIES;
export const ABILITY_KEYS = Object.keys(ABILITIES) as Ability[];
/** Only what the owner changed for this person. Anything left out follows the role. */
export type Permissions = Partial<Record<Ability, boolean>>;

const needed = new Map<string, Ability>(ABILITY_KEYS.flatMap((ability) => ABILITIES[ability].operations.map((name) => [name, ability] as const)));
export const abilityFor = (operation: string) => needed.get(operation);

/** Whether a role could hold this at all. The owner holds everything. */
export const mayHold = (role: Role, ability: Ability) => hasRole(role, ABILITIES[ability].role);

export function can(who: Pick<Ctx, "role" | "permissions">, ability: Ability): boolean {
  if (who.role === "owner") return true;
  return mayHold(who.role, ability) && (who.permissions?.[ability] ?? ABILITIES[ability].usual);
}

export const abilitiesOf = (who: Pick<Ctx, "role" | "permissions">) => ABILITY_KEYS.filter((ability) => can(who, ability));

/** Keeps only choices that differ from what the role gives anyway, and none the role could not hold. */
export const tidyPermissions = (role: Role, chosen: Permissions): Permissions =>
  Object.fromEntries(ABILITY_KEYS.filter((ability) => role !== "owner" && mayHold(role, ability) && chosen[ability] !== undefined && chosen[ability] !== ABILITIES[ability].usual).map((ability) => [ability, chosen[ability]]));
