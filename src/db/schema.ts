/**
 * TILLWISE database schema.
 *
 * Conventions
 * - Money is an integer number of minor units (kobo, cents) in `*_minor` columns.
 * - Quantities are integers in thousandths of the product's unit, in `*_milli` columns (1.5 kg = 1500).
 * - Every tenant table carries `business_id`, has row-level security, and references other tenant
 *   tables with composite (business_id, id) foreign keys, so a row can never point across tenants.
 * - Financial rows are immutable once posted: corrections void the row and record a new one.
 *   Column-level grants in the security migration enforce this for the runtime role.
 */
import type { TaxLine } from "@/core/sale-math";
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  customType,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  pgView,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const roleEnum = pgEnum("member_role", ["owner", "manager", "staff"]);
export const postingStatusEnum = pgEnum("posting_status", ["posted", "voided"]);
export const movementKindEnum = pgEnum("movement_kind", [
  "opening", "purchase", "sale", "sale_void", "adjustment", "return", "return_void", "purchase_void", "damage", "correction",
]);
export const paymentDirectionEnum = pgEnum("payment_direction", ["in", "out"]);
export const paymentMethodEnum = pgEnum("payment_method", ["cash", "transfer", "card", "other"]);
export const purchaseStatusEnum = pgEnum("purchase_status", ["ordered", "received", "voided"]);
export const quotationStatusEnum = pgEnum("quotation_status", ["open", "accepted", "declined", "expired"]);
export const documentStatusEnum = pgEnum("document_status", ["uploading", "stored", "indexed", "failed", "archived"]);
export const approvalStatusEnum = pgEnum("approval_status", ["pending", "executed", "rejected"]);
export const approvalLevelEnum = pgEnum("approval_level", ["confirm", "owner"]);
export const actorEnum = pgEnum("actor_type", ["user", "agent", "system"]);
export const accountKindEnum = pgEnum("account_kind", ["cash", "bank"]);
export const draftStatusEnum = pgEnum("draft_status", ["open", "posted", "discarded"]);
export const messageRoleEnum = pgEnum("message_role", ["user", "assistant"]);
export const partyStatusEnum = pgEnum("party_status", ["active", "inactive"]);
export const purchaseOrderStatusEnum = pgEnum("purchase_order_status", [
  "draft", "approved", "sent", "partial", "received", "closed", "voided",
]);
export const reminderKindEnum = pgEnum("reminder_kind", [
  "follow_up", "overdue_receivable", "supplier_payable", "delivery", "approval", "generic",
]);

const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });
const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const minor = (name: string) => bigint(name, { mode: "number" });
const milli = (name: string) => bigint(name, { mode: "number" });
const businessId = () =>
  uuid("business_id")
    .notNull()
    .references(() => businesses.id);

/** Composite foreign key that keeps a reference inside the tenant. */
const tenantFk = (
  name: string,
  own: [AnyPgColumn, AnyPgColumn],
  target: { businessId: AnyPgColumn; id: AnyPgColumn },
) => foreignKey({ name, columns: own, foreignColumns: [target.businessId, target.id] });

const voidColumns = () => ({
  status: postingStatusEnum("status").notNull().default("posted"),
  voidedAt: timestamp("voided_at", { withTimezone: true }),
  voidedBy: uuid("voided_by").references(() => users.id),
  voidReason: text("void_reason"),
});

// ── Identity & settings ──────────────────────────────────────────────────────

export const users = pgTable("users", {
  id: id(),
  workosUserId: text("workos_user_id").notNull().unique(),
  email: text("email").notNull(),
  name: text("name"),
  createdAt: createdAt(),
});

export const businesses = pgTable("businesses", {
  id: id(),
  workosOrganizationId: text("workos_organization_id").unique(),
  name: text("name").notNull(),
  /** One of the categories in src/core/business-categories.ts. Free text here so new ones can land without a migration. */
  category: text("category").notNull().default("other"),
  /** Two-letter ISO country code. Decides date formats and tax categories later. */
  country: text("country").notNull().default("NG"),
  currency: text("currency").notNull(),
  timezone: text("timezone").notNull(),
  address: text("address"),
  logoUrl: text("logo_url"),
  /** Owner-set preferences (phone layout, voice, approvals copy). JSON so new keys don't need migrations. */
  preferences: jsonb("preferences").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
  /** Expenses above this need the owner's approval when recorded by anyone else. */
  expenseApprovalMinor: minor("expense_approval_minor").notNull().default(0),
  /** A workspace filled with invented records to look around in. Labelled everywhere it appears. */
  isDemo: boolean("is_demo").notNull().default(false),
  createdAt: createdAt(),
});

export const memberships = pgTable(
  "memberships",
  {
    businessId: businessId(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    role: roleEnum("role").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.businessId, t.userId] }), index("memberships_user_idx").on(t.userId)],
);

/** Per-business sequences for human-readable numbers such as sale #42. */
export const counters = pgTable(
  "counters",
  { businessId: businessId(), name: text("name").notNull(), value: integer("value").notNull() },
  (t) => [primaryKey({ columns: [t.businessId, t.name] })],
);

// ── Parties & catalogue ──────────────────────────────────────────────────────

const partyColumns = () => ({
  id: id(),
  businessId: businessId(),
  name: text("name").notNull(),
  phone: text("phone"),
  email: text("email"),
  notes: text("notes"),
  contactPerson: text("contact_person"),
  address: text("address"),
  category: text("category"),
  status: partyStatusEnum("status").notNull().default("active"),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  createdAt: createdAt(),
});

export const customers = pgTable(
  "customers",
  {
    ...partyColumns(),
    tags: text("tags").array().notNull().default(sql`ARRAY[]::text[]`),
    termsDays: integer("terms_days").notNull().default(0),
  },
  (t) => [unique("customers_tenant_key").on(t.businessId, t.id)],
);

export const suppliers = pgTable(
  "suppliers",
  {
    ...partyColumns(),
    paymentTerms: text("payment_terms"),
  },
  (t) => [unique("suppliers_tenant_key").on(t.businessId, t.id)],
);

export const productCategories = pgTable(
  "product_categories",
  {
    id: id(),
    businessId: businessId(),
    name: text("name").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("product_categories_tenant_key").on(t.businessId, t.id),
    uniqueIndex("product_categories_name_key").on(t.businessId, sql`lower(${t.name})`),
  ],
);

export const products = pgTable(
  "products",
  {
    id: id(),
    businessId: businessId(),
    name: text("name").notNull(),
    sku: text("sku"),
    barcode: text("barcode"),
    categoryId: uuid("category_id"),
    description: text("description"),
    unit: text("unit").notNull().default("unit"),
    salePriceMinor: minor("sale_price_minor").notNull(),
    /** Average cost of one unit on the shelf. Receiving stock at a new price moves it (see core/sale-math.ts). */
    costPriceMinor: minor("cost_price_minor").notNull(),
    reorderLevelMilli: milli("reorder_level_milli").notNull().default(0),
    /** Set while a product is inactive: kept with its history, but not offered for sale. */
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique("products_tenant_key").on(t.businessId, t.id),
    uniqueIndex("products_sku_key").on(t.businessId, t.sku).where(sql`${t.sku} is not null`),
    uniqueIndex("products_barcode_key").on(t.businessId, t.barcode).where(sql`${t.barcode} is not null`),
    tenantFk("products_category_fk", [t.businessId, t.categoryId], productCategories),
    check("products_prices_valid", sql`${t.salePriceMinor} >= 0 and ${t.costPriceMinor} >= 0`),
  ],
);

/** One small picture per product, shrunk in the browser before it is sent. Apart from products so lists never load it. */
export const productImages = pgTable(
  "product_images",
  {
    id: id(),
    businessId: businessId(),
    productId: uuid("product_id").notNull(),
    mimeType: text("mime_type").notNull(),
    bytes: bytea("bytes").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("product_images_product_idx").on(t.businessId, t.productId, t.createdAt),
    tenantFk("product_images_product_fk", [t.businessId, t.productId], products),
  ],
);

/** Append-only stock ledger. Stock on hand is always the sum of deltas; it is never stored. */
export const stockMovements = pgTable(
  "stock_movements",
  {
    id: id(),
    businessId: businessId(),
    productId: uuid("product_id").notNull(),
    kind: movementKindEnum("kind").notNull(),
    deltaMilli: milli("delta_milli").notNull(),
    /** Cost of one unit when the stock moved, so a loss keeps the value it had that day. */
    unitCostMinor: minor("unit_cost_minor").notNull(),
    occurredOn: date("occurred_on").notNull(),
    saleId: uuid("sale_id"),
    purchaseId: uuid("purchase_id"),
    returnId: uuid("return_id"),
    /** The movement this one undoes. Unique, so nothing can be undone twice. */
    reversesId: uuid("reverses_id"),
    reason: text("reason"),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique("stock_movements_tenant_key").on(t.businessId, t.id),
    unique("stock_movements_reverses_key").on(t.businessId, t.reversesId),
    foreignKey({ name: "stock_movements_reverses_fk", columns: [t.businessId, t.reversesId], foreignColumns: [t.businessId, t.id] }),
    index("stock_movements_product_idx").on(t.businessId, t.productId),
    index("stock_movements_date_idx").on(t.businessId, t.occurredOn),
    check("stock_movements_nonzero", sql`${t.deltaMilli} <> 0`),
    tenantFk("stock_movements_product_fk", [t.businessId, t.productId], products),
    tenantFk("stock_movements_sale_fk", [t.businessId, t.saleId], sales),
    tenantFk("stock_movements_purchase_fk", [t.businessId, t.purchaseId], purchases),
    tenantFk("stock_movements_return_fk", [t.businessId, t.returnId], saleReturns),
  ],
);

// ── Sales & money ────────────────────────────────────────────────────────────

/** Where money sits. The balance is always worked out from the entries, never stored. */
export const accounts = pgTable(
  "accounts",
  {
    id: id(),
    businessId: businessId(),
    name: text("name").notNull(),
    kind: accountKindEnum("kind").notNull(),
    /** What it held before the first entry recorded here. */
    openingBalanceMinor: minor("opening_balance_minor").notNull().default(0),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    unique("accounts_tenant_key").on(t.businessId, t.id),
    uniqueIndex("accounts_name_key").on(t.businessId, sql`lower(${t.name})`),
  ],
);

/** Taxes the business chose to charge. TILLWISE ships none: what applies is for the owner to decide. */
export const taxRates = pgTable(
  "tax_rates",
  {
    id: id(),
    businessId: businessId(),
    name: text("name").notNull(),
    /** Thousandths of a percent: 7.5% is 7500. */
    rateMilli: integer("rate_milli").notNull(),
    /** Ticked for a new sale unless someone unticks it. */
    byDefault: boolean("by_default").notNull().default(false),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    unique("tax_rates_tenant_key").on(t.businessId, t.id),
    check("tax_rates_rate_valid", sql`${t.rateMilli} > 0 and ${t.rateMilli} <= 100000`),
  ],
);

export const sales = pgTable(
  "sales",
  {
    id: id(),
    businessId: businessId(),
    number: integer("number").notNull(),
    customerId: uuid("customer_id"),
    occurredOn: date("occurred_on").notNull(),
    subtotalMinor: minor("subtotal_minor").notNull(),
    discountMinor: minor("discount_minor").notNull().default(0),
    taxMinor: minor("tax_minor").notNull().default(0),
    /** The taxes behind tax_minor, copied so a later rate change leaves this sale alone. */
    taxLines: jsonb("tax_lines").$type<TaxLine[]>().notNull().default(sql`'[]'::jsonb`),
    totalMinor: minor("total_minor").notNull(),
    /** The number on the shop's own receipt or invoice, if it has one. */
    reference: text("reference"),
    note: text("note"),
    ...voidColumns(),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique("sales_tenant_key").on(t.businessId, t.id),
    unique("sales_number_key").on(t.businessId, t.number),
    index("sales_date_idx").on(t.businessId, t.occurredOn),
    tenantFk("sales_customer_fk", [t.businessId, t.customerId], customers),
    check(
      "sales_total_consistent",
      sql`${t.totalMinor} = ${t.subtotalMinor} - ${t.discountMinor} + ${t.taxMinor} and ${t.discountMinor} between 0 and ${t.subtotalMinor} and ${t.taxMinor} >= 0`,
    ),
  ],
);

export const saleItems = pgTable(
  "sale_items",
  {
    id: id(),
    businessId: businessId(),
    saleId: uuid("sale_id").notNull(),
    /** Where the line stood when it was entered, so a receipt reads the same every time. */
    position: integer("position").notNull().default(0),
    productId: uuid("product_id").notNull(),
    /** Snapshots: later product edits must not change history. */
    productName: text("product_name").notNull(),
    quantityMilli: milli("quantity_milli").notNull(),
    unitPriceMinor: minor("unit_price_minor").notNull(),
    lineTotalMinor: minor("line_total_minor").notNull(),
    lineCostMinor: minor("line_cost_minor").notNull(),
  },
  (t) => [
    unique("sale_items_tenant_key").on(t.businessId, t.id),
    index("sale_items_sale_idx").on(t.businessId, t.saleId),
    index("sale_items_product_idx").on(t.businessId, t.productId),
    tenantFk("sale_items_sale_fk", [t.businessId, t.saleId], sales),
    tenantFk("sale_items_product_fk", [t.businessId, t.productId], products),
    check("sale_items_quantity_positive", sql`${t.quantityMilli} > 0`),
  ],
);

/**
 * A sale someone started and has not confirmed. It lives apart from `sales`, so no total, balance or stock figure
 * can ever pick it up. Confirming one records a normal sale from `input`.
 */
export const saleDrafts = pgTable(
  "sale_drafts",
  {
    id: id(),
    businessId: businessId(),
    label: text("label").notNull(),
    input: jsonb("input").$type<Record<string, unknown>>().notNull(),
    status: draftStatusEnum("status").notNull().default("open"),
    saleId: uuid("sale_id"),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("sale_drafts_status_idx").on(t.businessId, t.status),
    tenantFk("sale_drafts_sale_fk", [t.businessId, t.saleId], sales),
  ],
);

/** Goods brought back. It reduces what the sale is worth and, when more was paid than is now due, refunds the rest. */
export const saleReturns = pgTable(
  "sale_returns",
  {
    id: id(),
    businessId: businessId(),
    number: integer("number").notNull(),
    saleId: uuid("sale_id").notNull(),
    customerId: uuid("customer_id"),
    occurredOn: date("occurred_on").notNull(),
    /** Goods at the price paid, after their share of the sale's discount. */
    netMinor: minor("net_minor").notNull(),
    taxMinor: minor("tax_minor").notNull().default(0),
    totalMinor: minor("total_minor").notNull(),
    /** Cost of what went back on the shelf. Goods too damaged to sell again stay a cost of the sale. */
    costMinor: minor("cost_minor").notNull(),
    refundMinor: minor("refund_minor").notNull(),
    reason: text("reason").notNull(),
    ...voidColumns(),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique("sale_returns_tenant_key").on(t.businessId, t.id),
    unique("sale_returns_number_key").on(t.businessId, t.number),
    index("sale_returns_date_idx").on(t.businessId, t.occurredOn),
    index("sale_returns_sale_idx").on(t.businessId, t.saleId),
    tenantFk("sale_returns_sale_fk", [t.businessId, t.saleId], sales),
    tenantFk("sale_returns_customer_fk", [t.businessId, t.customerId], customers),
    check(
      "sale_returns_consistent",
      sql`${t.totalMinor} = ${t.netMinor} + ${t.taxMinor} and ${t.netMinor} >= 0 and ${t.taxMinor} >= 0 and ${t.costMinor} >= 0 and ${t.refundMinor} between 0 and ${t.totalMinor}`,
    ),
  ],
);

export const saleReturnItems = pgTable(
  "sale_return_items",
  {
    id: id(),
    businessId: businessId(),
    returnId: uuid("return_id").notNull(),
    saleItemId: uuid("sale_item_id").notNull(),
    productId: uuid("product_id").notNull(),
    quantityMilli: milli("quantity_milli").notNull(),
    netMinor: minor("net_minor").notNull(),
    taxMinor: minor("tax_minor").notNull(),
    costMinor: minor("cost_minor").notNull(),
    restocked: boolean("restocked").notNull(),
  },
  (t) => [
    index("sale_return_items_return_idx").on(t.businessId, t.returnId),
    index("sale_return_items_item_idx").on(t.businessId, t.saleItemId),
    tenantFk("sale_return_items_return_fk", [t.businessId, t.returnId], saleReturns),
    tenantFk("sale_return_items_sale_item_fk", [t.businessId, t.saleItemId], saleItems),
    tenantFk("sale_return_items_product_fk", [t.businessId, t.productId], products),
    check("sale_return_items_quantity_positive", sql`${t.quantityMilli} > 0`),
  ],
);

/** Money received from customers ("in"), or paid out to suppliers and refunded to customers ("out"). */
export const payments = pgTable(
  "payments",
  {
    id: id(),
    businessId: businessId(),
    direction: paymentDirectionEnum("direction").notNull(),
    customerId: uuid("customer_id"),
    supplierId: uuid("supplier_id"),
    saleId: uuid("sale_id"),
    purchaseId: uuid("purchase_id"),
    /** Set on a refund: the return it was paid for. */
    returnId: uuid("return_id"),
    accountId: uuid("account_id").notNull(),
    amountMinor: minor("amount_minor").notNull(),
    method: paymentMethodEnum("method").notNull(),
    reference: text("reference"),
    occurredOn: date("occurred_on").notNull(),
    note: text("note"),
    ...voidColumns(),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique("payments_tenant_key").on(t.businessId, t.id),
    index("payments_date_idx").on(t.businessId, t.occurredOn),
    index("payments_account_idx").on(t.businessId, t.accountId),
    index("payments_customer_idx").on(t.businessId, t.customerId),
    tenantFk("payments_customer_fk", [t.businessId, t.customerId], customers),
    tenantFk("payments_supplier_fk", [t.businessId, t.supplierId], suppliers),
    tenantFk("payments_sale_fk", [t.businessId, t.saleId], sales),
    tenantFk("payments_purchase_fk", [t.businessId, t.purchaseId], purchases),
    tenantFk("payments_return_fk", [t.businessId, t.returnId], saleReturns),
    tenantFk("payments_account_fk", [t.businessId, t.accountId], accounts),
    check("payments_amount_positive", sql`${t.amountMinor} > 0`),
    check(
      "payments_direction_consistent",
      sql`case when ${t.returnId} is not null then ${t.direction} = 'out' and ${t.saleId} is not null and ${t.supplierId} is null and ${t.purchaseId} is null when ${t.direction} = 'in' then ${t.supplierId} is null and ${t.purchaseId} is null else ${t.customerId} is null and ${t.saleId} is null end`,
    ),
  ],
);

/**
 * What each payment settled. One transfer can clear several sales, and one sale can be paid in several goes, so this
 * is where "how much of this sale is still owed" comes from.
 */
export const paymentAllocations = pgTable(
  "payment_allocations",
  {
    id: id(),
    businessId: businessId(),
    paymentId: uuid("payment_id").notNull(),
    saleId: uuid("sale_id"),
    purchaseId: uuid("purchase_id"),
    amountMinor: minor("amount_minor").notNull(),
  },
  (t) => [
    index("payment_allocations_payment_idx").on(t.businessId, t.paymentId),
    index("payment_allocations_sale_idx").on(t.businessId, t.saleId),
    index("payment_allocations_purchase_idx").on(t.businessId, t.purchaseId),
    tenantFk("payment_allocations_payment_fk", [t.businessId, t.paymentId], payments),
    tenantFk("payment_allocations_sale_fk", [t.businessId, t.saleId], sales),
    tenantFk("payment_allocations_purchase_fk", [t.businessId, t.purchaseId], purchases),
    check("payment_allocations_valid", sql`${t.amountMinor} > 0 and (${t.saleId} is null) <> (${t.purchaseId} is null)`),
  ],
);

/** Money moved between the business's own accounts. Never income and never an expense. */
export const accountTransfers = pgTable(
  "account_transfers",
  {
    id: id(),
    businessId: businessId(),
    fromAccountId: uuid("from_account_id").notNull(),
    toAccountId: uuid("to_account_id").notNull(),
    amountMinor: minor("amount_minor").notNull(),
    occurredOn: date("occurred_on").notNull(),
    note: text("note"),
    ...voidColumns(),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index("account_transfers_date_idx").on(t.businessId, t.occurredOn),
    tenantFk("account_transfers_from_fk", [t.businessId, t.fromAccountId], accounts),
    tenantFk("account_transfers_to_fk", [t.businessId, t.toAccountId], accounts),
    check("account_transfers_valid", sql`${t.amountMinor} > 0 and ${t.fromAccountId} <> ${t.toAccountId}`),
  ],
);

/** `slug` is what an expense stores. The name can be reworded without touching any record. */
export const expenseCategories = pgTable(
  "expense_categories",
  {
    businessId: businessId(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.businessId, t.slug] }),
    uniqueIndex("expense_categories_name_key").on(t.businessId, sql`lower(${t.name})`),
  ],
);

export const expenses = pgTable(
  "expenses",
  {
    id: id(),
    businessId: businessId(),
    category: text("category").notNull(),
    description: text("description").notNull(),
    amountMinor: minor("amount_minor").notNull(),
    method: paymentMethodEnum("method").notNull(),
    occurredOn: date("occurred_on").notNull(),
    accountId: uuid("account_id").notNull(),
    supplierId: uuid("supplier_id"),
    /** Number on the paper receipt or bill that backs this up. */
    documentRef: text("document_ref"),
    documentId: uuid("document_id"),
    notes: text("notes"),
    ...voidColumns(),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index("expenses_date_idx").on(t.businessId, t.occurredOn),
    tenantFk("expenses_supplier_fk", [t.businessId, t.supplierId], suppliers),
    tenantFk("expenses_document_fk", [t.businessId, t.documentId], documents),
    tenantFk("expenses_account_fk", [t.businessId, t.accountId], accounts),
    foreignKey({
      name: "expenses_category_fk",
      columns: [t.businessId, t.category],
      foreignColumns: [expenseCategories.businessId, expenseCategories.slug],
    }),
    check("expenses_amount_positive", sql`${t.amountMinor} > 0`),
  ],
);

// ── Purchasing ───────────────────────────────────────────────────────────────

export const quotations = pgTable(
  "quotations",
  {
    id: id(),
    businessId: businessId(),
    supplierId: uuid("supplier_id").notNull(),
    documentId: uuid("document_id"),
    status: quotationStatusEnum("status").notNull().default("open"),
    quotedOn: date("quoted_on").notNull(),
    validUntil: date("valid_until"),
    notes: text("notes"),
    deliveryFeeMinor: minor("delivery_fee_minor").notNull().default(0),
    deliveryDays: integer("delivery_days"),
    paymentTerms: text("payment_terms"),
    conditions: text("conditions"),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique("quotations_tenant_key").on(t.businessId, t.id),
    tenantFk("quotations_supplier_fk", [t.businessId, t.supplierId], suppliers),
    tenantFk("quotations_document_fk", [t.businessId, t.documentId], documents),
  ],
);

export const quotationItems = pgTable(
  "quotation_items",
  {
    id: id(),
    businessId: businessId(),
    quotationId: uuid("quotation_id").notNull(),
    position: integer("position").notNull().default(0),
    productId: uuid("product_id"),
    description: text("description").notNull(),
    unit: text("unit").notNull().default("unit"),
    quantityMilli: milli("quantity_milli").notNull(),
    unitCostMinor: minor("unit_cost_minor").notNull(),
    /** How much of the product's own unit one quoted unit holds, in thousandths. Empty until someone says. */
    baseMilli: milli("base_milli"),
  },
  (t) => [
    check("quotation_items_base_positive", sql`${t.baseMilli} > 0`),
    tenantFk("quotation_items_quotation_fk", [t.businessId, t.quotationId], quotations),
    tenantFk("quotation_items_product_fk", [t.businessId, t.productId], products),
    check("quotation_items_valid", sql`${t.quantityMilli} > 0 and ${t.unitCostMinor} >= 0`),
  ],
);

export const purchaseOrders = pgTable(
  "purchase_orders",
  {
    id: id(),
    businessId: businessId(),
    number: integer("number").notNull(),
    supplierId: uuid("supplier_id").notNull(),
    quotationId: uuid("quotation_id"),
    status: purchaseOrderStatusEnum("status").notNull().default("draft"),
    orderedOn: date("ordered_on").notNull(),
    expectedOn: date("expected_on"),
    deliveryFeeMinor: minor("delivery_fee_minor").notNull().default(0),
    paymentTerms: text("payment_terms"),
    note: text("note"),
    totalMinor: minor("total_minor").notNull(),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    approvedBy: uuid("approved_by").references(() => users.id),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    closeReason: text("close_reason"),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedBy: uuid("voided_by").references(() => users.id),
    voidReason: text("void_reason"),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique("purchase_orders_tenant_key").on(t.businessId, t.id),
    unique("purchase_orders_number_key").on(t.businessId, t.number),
    tenantFk("purchase_orders_supplier_fk", [t.businessId, t.supplierId], suppliers),
    tenantFk("purchase_orders_quotation_fk", [t.businessId, t.quotationId], quotations),
    check("purchase_orders_total_positive", sql`${t.totalMinor} >= 0`),
  ],
);

export const purchaseOrderItems = pgTable(
  "purchase_order_items",
  {
    id: id(),
    businessId: businessId(),
    orderId: uuid("order_id").notNull(),
    position: integer("position").notNull().default(0),
    productId: uuid("product_id").notNull(),
    orderedMilli: milli("ordered_milli").notNull(),
    unitCostMinor: minor("unit_cost_minor").notNull(),
    lineTotalMinor: minor("line_total_minor").notNull(),
    receivedMilli: milli("received_milli").notNull().default(0),
  },
  (t) => [
    index("purchase_order_items_order_idx").on(t.businessId, t.orderId),
    tenantFk("purchase_order_items_order_fk", [t.businessId, t.orderId], purchaseOrders),
    tenantFk("purchase_order_items_product_fk", [t.businessId, t.productId], products),
    check(
      "purchase_order_items_valid",
      sql`${t.orderedMilli} > 0 and ${t.unitCostMinor} >= 0 and ${t.receivedMilli} >= 0`,
    ),
  ],
);

export const customerCaseKindEnum = pgEnum("customer_case_kind", ["enquiry", "complaint"]);
export const customerCaseStatusEnum = pgEnum("customer_case_status", ["open", "resolved"]);

/** Something a customer asked or complained about, and how it ended. */
export const customerCases = pgTable(
  "customer_cases",
  {
    id: id(),
    businessId: businessId(),
    customerId: uuid("customer_id").notNull(),
    kind: customerCaseKindEnum("kind").notNull(),
    subject: text("subject").notNull(),
    details: text("details"),
    status: customerCaseStatusEnum("status").notNull().default("open"),
    resolution: text("resolution"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedBy: uuid("resolved_by").references(() => users.id),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index("customer_cases_customer_idx").on(t.businessId, t.customerId),
    tenantFk("customer_cases_customer_fk", [t.businessId, t.customerId], customers),
  ],
);

export const reminders = pgTable(
  "reminders",
  {
    id: id(),
    businessId: businessId(),
    kind: reminderKindEnum("kind").notNull(),
    title: text("title").notNull(),
    note: text("note"),
    dueOn: date("due_on").notNull(),
    customerId: uuid("customer_id"),
    supplierId: uuid("supplier_id"),
    saleId: uuid("sale_id"),
    purchaseId: uuid("purchase_id"),
    orderId: uuid("order_id"),
    doneAt: timestamp("done_at", { withTimezone: true }),
    doneBy: uuid("done_by").references(() => users.id),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index("reminders_due_idx").on(t.businessId, t.dueOn),
    index("reminders_customer_idx").on(t.businessId, t.customerId),
    index("reminders_supplier_idx").on(t.businessId, t.supplierId),
    tenantFk("reminders_customer_fk", [t.businessId, t.customerId], customers),
    tenantFk("reminders_supplier_fk", [t.businessId, t.supplierId], suppliers),
    tenantFk("reminders_sale_fk", [t.businessId, t.saleId], sales),
    tenantFk("reminders_purchase_fk", [t.businessId, t.purchaseId], purchases),
    tenantFk("reminders_order_fk", [t.businessId, t.orderId], purchaseOrders),
  ],
);

export const purchases = pgTable(
  "purchases",
  {
    id: id(),
    businessId: businessId(),
    number: integer("number").notNull(),
    /** Empty when goods were paid for in full from someone who is not on file. */
    supplierId: uuid("supplier_id"),
    /** The supplier's own invoice number. */
    reference: text("reference"),
    note: text("note"),
    quotationId: uuid("quotation_id"),
    documentId: uuid("document_id"),
    orderId: uuid("order_id"),
    status: purchaseStatusEnum("status").notNull().default("ordered"),
    orderedOn: date("ordered_on").notNull(),
    receivedOn: date("received_on"),
    totalMinor: minor("total_minor").notNull(),
    /** The supplier's invoice, once it comes. It says what they ask for; what is owed stays the value of what arrived. */
    invoicedOn: date("invoiced_on"),
    dueOn: date("due_on"),
    invoiceTotalMinor: minor("invoice_total_minor"),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedBy: uuid("voided_by").references(() => users.id),
    voidReason: text("void_reason"),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    check("purchases_invoice_total_positive", sql`${t.invoiceTotalMinor} >= 0`),
    unique("purchases_tenant_key").on(t.businessId, t.id),
    unique("purchases_number_key").on(t.businessId, t.number),
    tenantFk("purchases_supplier_fk", [t.businessId, t.supplierId], suppliers),
    tenantFk("purchases_quotation_fk", [t.businessId, t.quotationId], quotations),
    tenantFk("purchases_document_fk", [t.businessId, t.documentId], documents),
    tenantFk("purchases_order_fk", [t.businessId, t.orderId], purchaseOrders),
  ],
);

export const purchaseItems = pgTable(
  "purchase_items",
  {
    id: id(),
    businessId: businessId(),
    purchaseId: uuid("purchase_id").notNull(),
    position: integer("position").notNull().default(0),
    productId: uuid("product_id").notNull(),
    quantityMilli: milli("quantity_milli").notNull(),
    unitCostMinor: minor("unit_cost_minor").notNull(),
    lineTotalMinor: minor("line_total_minor").notNull(),
  },
  (t) => [
    index("purchase_items_purchase_idx").on(t.businessId, t.purchaseId),
    tenantFk("purchase_items_purchase_fk", [t.businessId, t.purchaseId], purchases),
    tenantFk("purchase_items_product_fk", [t.businessId, t.productId], products),
    check("purchase_items_valid", sql`${t.quantityMilli} > 0 and ${t.unitCostMinor} >= 0`),
  ],
);

// ── Documents ────────────────────────────────────────────────────────────────

/** Metadata for a file whose bytes live in Box. */
export const documents = pgTable(
  "documents",
  {
    id: id(),
    businessId: businessId(),
    title: text("title").notNull(),
    kind: text("kind").notNull().default("other"),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    sha256: text("sha256").notNull(),
    boxFileId: text("box_file_id"),
    status: documentStatusEnum("status").notNull().default("uploading"),
    error: text("error"),
    uploadedBy: uuid("uploaded_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique("documents_tenant_key").on(t.businessId, t.id),
    uniqueIndex("documents_box_file_key").on(t.boxFileId).where(sql`${t.boxFileId} is not null`),
  ],
);

/** Extracted text. Pinecone holds the vector under this row's id; citations are always read from here. */
export const documentChunks = pgTable(
  "document_chunks",
  {
    id: id(),
    businessId: businessId(),
    documentId: uuid("document_id").notNull(),
    position: integer("position").notNull(),
    page: integer("page"),
    content: text("content").notNull(),
  },
  (t) => [
    unique("document_chunks_position_key").on(t.businessId, t.documentId, t.position),
    tenantFk("document_chunks_document_fk", [t.businessId, t.documentId], documents),
  ],
);

export const reports = pgTable(
  "reports",
  {
    id: id(),
    businessId: businessId(),
    kind: text("kind").notNull(),
    periodStart: date("period_start").notNull(),
    periodEnd: date("period_end").notNull(),
    /** Figures as calculated at generation time. Narrative text may quote these but never replaces them. */
    figures: jsonb("figures").notNull(),
    narrative: text("narrative"),
    documentId: uuid("document_id"),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [tenantFk("reports_document_fk", [t.businessId, t.documentId], documents)],
);

// ── Copilot ──────────────────────────────────────────────────────────────────

export const conversations = pgTable(
  "conversations",
  {
    id: id(),
    businessId: businessId(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    title: text("title"),
    createdAt: createdAt(),
  },
  (t) => [unique("conversations_tenant_key").on(t.businessId, t.id)],
);

/** Verbatim model transcript. Append-only: the API rejects histories whose thinking blocks were edited. */
export const messages = pgTable(
  "messages",
  {
    id: id(),
    businessId: businessId(),
    conversationId: uuid("conversation_id").notNull(),
    position: integer("position").notNull(),
    role: messageRoleEnum("role").notNull(),
    content: jsonb("content").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique("messages_position_key").on(t.businessId, t.conversationId, t.position),
    tenantFk("messages_conversation_fk", [t.businessId, t.conversationId], conversations),
  ],
);

/** Durable facts the business asked the copilot to remember. Never a source of financial figures. */
export const memories = pgTable("memories", {
  id: id(),
  businessId: businessId(),
  content: text("content").notNull(),
  createdBy: uuid("created_by").references(() => users.id),
  createdAt: createdAt(),
});

// ── Control plane: approvals, audit, idempotency, notifications ──────────────

export const approvals = pgTable(
  "approvals",
  {
    id: id(),
    businessId: businessId(),
    command: text("command").notNull(),
    input: jsonb("input").notNull(),
    summary: text("summary").notNull(),
    /** "confirm": the requester may confirm their own request. "owner": only an owner may. */
    level: approvalLevelEnum("level").notNull(),
    status: approvalStatusEnum("status").notNull().default("pending"),
    requestedBy: uuid("requested_by")
      .notNull()
      .references(() => users.id),
    requestedVia: actorEnum("requested_via").notNull(),
    conversationId: uuid("conversation_id"),
    decidedBy: uuid("decided_by").references(() => users.id),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decisionNote: text("decision_note"),
    result: jsonb("result"),
    createdAt: createdAt(),
  },
  (t) => [
    index("approvals_status_idx").on(t.businessId, t.status),
    tenantFk("approvals_conversation_fk", [t.businessId, t.conversationId], conversations),
  ],
);

export const auditEvents = pgTable(
  "audit_events",
  {
    id: id(),
    businessId: businessId(),
    actor: actorEnum("actor").notNull(),
    userId: uuid("user_id").references(() => users.id),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: uuid("entity_id"),
    details: jsonb("details").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("audit_events_time_idx").on(t.businessId, t.createdAt),
    index("audit_events_entity_idx").on(t.businessId, t.entityType, t.entityId),
  ],
);

export const commandExecutions = pgTable(
  "command_executions",
  {
    businessId: businessId(),
    idempotencyKey: text("idempotency_key").notNull(),
    fingerprint: text("fingerprint").notNull(),
    outcome: jsonb("outcome"),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.businessId, t.idempotencyKey] })],
);

export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    businessId: businessId(),
    /** Null means every owner of the business. */
    userId: uuid("user_id").references(() => users.id),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    href: text("href"),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("notifications_time_idx").on(t.businessId, t.createdAt)],
);

/**
 * Balances, defined once in drizzle/0003 so that a list, a page, a payment and a total can never disagree about what is
 * owed. The views run with the caller's rights, so row-level security applies to them too.
 */
export const saleBalances = pgView("sale_balances", {
  businessId: uuid("business_id").notNull(),
  saleId: uuid("sale_id").notNull(),
  returnedMinor: minor("returned_minor").notNull(),
  paidMinor: minor("paid_minor").notNull(),
  refundedMinor: minor("refunded_minor").notNull(),
  outstandingMinor: minor("outstanding_minor").notNull(),
}).existing();

export const purchaseBalances = pgView("purchase_balances", {
  businessId: uuid("business_id").notNull(),
  purchaseId: uuid("purchase_id").notNull(),
  paidMinor: minor("paid_minor").notNull(),
  outstandingMinor: minor("outstanding_minor").notNull(),
}).existing();

/** Positive: they owe the business. Negative: they are in credit. */
export const customerBalances = pgView("customer_balances", {
  businessId: uuid("business_id").notNull(),
  customerId: uuid("customer_id").notNull(),
  balanceMinor: minor("balance_minor").notNull(),
}).existing();

/** Positive: the business owes them. Negative: they were paid in advance. */
export const supplierBalances = pgView("supplier_balances", {
  businessId: uuid("business_id").notNull(),
  supplierId: uuid("supplier_id").notNull(),
  balanceMinor: minor("balance_minor").notNull(),
}).existing();

export const accountBalances = pgView("account_balances", {
  businessId: uuid("business_id").notNull(),
  accountId: uuid("account_id").notNull(),
  balanceMinor: minor("balance_minor").notNull(),
}).existing();
