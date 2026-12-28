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
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const roleEnum = pgEnum("member_role", ["owner", "manager", "staff"]);
export const postingStatusEnum = pgEnum("posting_status", ["posted", "voided"]);
export const movementKindEnum = pgEnum("movement_kind", ["opening", "purchase", "sale", "sale_void", "adjustment"]);
export const paymentDirectionEnum = pgEnum("payment_direction", ["in", "out"]);
export const paymentMethodEnum = pgEnum("payment_method", ["cash", "transfer", "card", "other"]);
export const purchaseStatusEnum = pgEnum("purchase_status", ["ordered", "received", "voided"]);
export const quotationStatusEnum = pgEnum("quotation_status", ["open", "accepted", "declined", "expired"]);
export const documentStatusEnum = pgEnum("document_status", ["uploading", "stored", "indexed", "failed", "archived"]);
export const approvalStatusEnum = pgEnum("approval_status", ["pending", "executed", "rejected"]);
export const approvalLevelEnum = pgEnum("approval_level", ["confirm", "owner"]);
export const actorEnum = pgEnum("actor_type", ["user", "agent", "system"]);
export const messageRoleEnum = pgEnum("message_role", ["user", "assistant"]);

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
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  createdAt: createdAt(),
});

export const customers = pgTable("customers", partyColumns(), (t) => [
  unique("customers_tenant_key").on(t.businessId, t.id),
]);

export const suppliers = pgTable("suppliers", partyColumns(), (t) => [
  unique("suppliers_tenant_key").on(t.businessId, t.id),
]);

export const products = pgTable(
  "products",
  {
    id: id(),
    businessId: businessId(),
    name: text("name").notNull(),
    sku: text("sku"),
    unit: text("unit").notNull().default("unit"),
    salePriceMinor: minor("sale_price_minor").notNull(),
    costPriceMinor: minor("cost_price_minor").notNull(),
    reorderLevelMilli: milli("reorder_level_milli").notNull().default(0),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    unique("products_tenant_key").on(t.businessId, t.id),
    uniqueIndex("products_sku_key").on(t.businessId, t.sku).where(sql`${t.sku} is not null`),
    check("products_prices_valid", sql`${t.salePriceMinor} >= 0 and ${t.costPriceMinor} >= 0`),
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
    saleId: uuid("sale_id"),
    purchaseId: uuid("purchase_id"),
    reason: text("reason"),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index("stock_movements_product_idx").on(t.businessId, t.productId),
    check("stock_movements_nonzero", sql`${t.deltaMilli} <> 0`),
    tenantFk("stock_movements_product_fk", [t.businessId, t.productId], products),
    tenantFk("stock_movements_sale_fk", [t.businessId, t.saleId], sales),
    tenantFk("stock_movements_purchase_fk", [t.businessId, t.purchaseId], purchases),
  ],
);

// ── Sales & money ────────────────────────────────────────────────────────────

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
    totalMinor: minor("total_minor").notNull(),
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
    productId: uuid("product_id").notNull(),
    /** Snapshots: later product edits must not change history. */
    productName: text("product_name").notNull(),
    quantityMilli: milli("quantity_milli").notNull(),
    unitPriceMinor: minor("unit_price_minor").notNull(),
    lineTotalMinor: minor("line_total_minor").notNull(),
    lineCostMinor: minor("line_cost_minor").notNull(),
  },
  (t) => [
    index("sale_items_sale_idx").on(t.businessId, t.saleId),
    tenantFk("sale_items_sale_fk", [t.businessId, t.saleId], sales),
    tenantFk("sale_items_product_fk", [t.businessId, t.productId], products),
    check("sale_items_quantity_positive", sql`${t.quantityMilli} > 0`),
  ],
);

/** Money received from customers ("in") or paid to suppliers ("out"). */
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
    amountMinor: minor("amount_minor").notNull(),
    method: paymentMethodEnum("method").notNull(),
    occurredOn: date("occurred_on").notNull(),
    note: text("note"),
    ...voidColumns(),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index("payments_date_idx").on(t.businessId, t.occurredOn),
    index("payments_customer_idx").on(t.businessId, t.customerId),
    tenantFk("payments_customer_fk", [t.businessId, t.customerId], customers),
    tenantFk("payments_supplier_fk", [t.businessId, t.supplierId], suppliers),
    tenantFk("payments_sale_fk", [t.businessId, t.saleId], sales),
    tenantFk("payments_purchase_fk", [t.businessId, t.purchaseId], purchases),
    check("payments_amount_positive", sql`${t.amountMinor} > 0`),
    check(
      "payments_direction_consistent",
      sql`(${t.direction} = 'in' and ${t.supplierId} is null and ${t.purchaseId} is null) or (${t.direction} = 'out' and ${t.customerId} is null and ${t.saleId} is null)`,
    ),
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
    supplierId: uuid("supplier_id"),
    documentId: uuid("document_id"),
    ...voidColumns(),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index("expenses_date_idx").on(t.businessId, t.occurredOn),
    tenantFk("expenses_supplier_fk", [t.businessId, t.supplierId], suppliers),
    tenantFk("expenses_document_fk", [t.businessId, t.documentId], documents),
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
    productId: uuid("product_id"),
    description: text("description").notNull(),
    quantityMilli: milli("quantity_milli").notNull(),
    unitCostMinor: minor("unit_cost_minor").notNull(),
  },
  (t) => [
    tenantFk("quotation_items_quotation_fk", [t.businessId, t.quotationId], quotations),
    tenantFk("quotation_items_product_fk", [t.businessId, t.productId], products),
    check("quotation_items_valid", sql`${t.quantityMilli} > 0 and ${t.unitCostMinor} >= 0`),
  ],
);

export const purchases = pgTable(
  "purchases",
  {
    id: id(),
    businessId: businessId(),
    number: integer("number").notNull(),
    supplierId: uuid("supplier_id").notNull(),
    quotationId: uuid("quotation_id"),
    documentId: uuid("document_id"),
    status: purchaseStatusEnum("status").notNull().default("ordered"),
    orderedOn: date("ordered_on").notNull(),
    receivedOn: date("received_on"),
    totalMinor: minor("total_minor").notNull(),
    voidReason: text("void_reason"),
    createdBy: uuid("created_by").references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique("purchases_tenant_key").on(t.businessId, t.id),
    unique("purchases_number_key").on(t.businessId, t.number),
    tenantFk("purchases_supplier_fk", [t.businessId, t.supplierId], suppliers),
    tenantFk("purchases_quotation_fk", [t.businessId, t.quotationId], quotations),
    tenantFk("purchases_document_fk", [t.businessId, t.documentId], documents),
  ],
);

export const purchaseItems = pgTable(
  "purchase_items",
  {
    id: id(),
    businessId: businessId(),
    purchaseId: uuid("purchase_id").notNull(),
    productId: uuid("product_id").notNull(),
    quantityMilli: milli("quantity_milli").notNull(),
    unitCostMinor: minor("unit_cost_minor").notNull(),
    lineTotalMinor: minor("line_total_minor").notNull(),
  },
  (t) => [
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
