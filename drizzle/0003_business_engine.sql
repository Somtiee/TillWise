CREATE TYPE "public"."account_kind" AS ENUM('cash', 'bank');--> statement-breakpoint
CREATE TYPE "public"."draft_status" AS ENUM('open', 'posted', 'discarded');--> statement-breakpoint
ALTER TYPE "public"."movement_kind" ADD VALUE 'return';--> statement-breakpoint
ALTER TYPE "public"."movement_kind" ADD VALUE 'return_void';--> statement-breakpoint
ALTER TYPE "public"."movement_kind" ADD VALUE 'purchase_void';--> statement-breakpoint
ALTER TYPE "public"."movement_kind" ADD VALUE 'damage';--> statement-breakpoint
ALTER TYPE "public"."movement_kind" ADD VALUE 'correction';--> statement-breakpoint
CREATE TABLE "account_transfers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"from_account_id" uuid NOT NULL,
	"to_account_id" uuid NOT NULL,
	"amount_minor" bigint NOT NULL,
	"occurred_on" date NOT NULL,
	"note" text,
	"status" "posting_status" DEFAULT 'posted' NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by" uuid,
	"void_reason" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "account_transfers_valid" CHECK ("account_transfers"."amount_minor" > 0 and "account_transfers"."from_account_id" <> "account_transfers"."to_account_id")
);
--> statement-breakpoint
CREATE TABLE "accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"name" text NOT NULL,
	"kind" "account_kind" NOT NULL,
	"opening_balance_minor" bigint DEFAULT 0 NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "accounts_tenant_key" UNIQUE("business_id","id")
);
--> statement-breakpoint
CREATE TABLE "expense_categories" (
	"business_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expense_categories_business_id_slug_pk" PRIMARY KEY("business_id","slug")
);
--> statement-breakpoint
CREATE TABLE "payment_allocations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"payment_id" uuid NOT NULL,
	"sale_id" uuid,
	"purchase_id" uuid,
	"amount_minor" bigint NOT NULL,
	CONSTRAINT "payment_allocations_valid" CHECK ("payment_allocations"."amount_minor" > 0 and ("payment_allocations"."sale_id" is null) <> ("payment_allocations"."purchase_id" is null))
);
--> statement-breakpoint
CREATE TABLE "product_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_categories_tenant_key" UNIQUE("business_id","id")
);
--> statement-breakpoint
CREATE TABLE "product_images" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"mime_type" text NOT NULL,
	"bytes" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sale_drafts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"label" text NOT NULL,
	"input" jsonb NOT NULL,
	"status" "draft_status" DEFAULT 'open' NOT NULL,
	"sale_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sale_return_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"return_id" uuid NOT NULL,
	"sale_item_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"quantity_milli" bigint NOT NULL,
	"net_minor" bigint NOT NULL,
	"tax_minor" bigint NOT NULL,
	"cost_minor" bigint NOT NULL,
	"restocked" boolean NOT NULL,
	CONSTRAINT "sale_return_items_quantity_positive" CHECK ("sale_return_items"."quantity_milli" > 0)
);
--> statement-breakpoint
CREATE TABLE "sale_returns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"sale_id" uuid NOT NULL,
	"customer_id" uuid,
	"occurred_on" date NOT NULL,
	"net_minor" bigint NOT NULL,
	"tax_minor" bigint DEFAULT 0 NOT NULL,
	"total_minor" bigint NOT NULL,
	"cost_minor" bigint NOT NULL,
	"refund_minor" bigint NOT NULL,
	"reason" text NOT NULL,
	"status" "posting_status" DEFAULT 'posted' NOT NULL,
	"voided_at" timestamp with time zone,
	"voided_by" uuid,
	"void_reason" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sale_returns_tenant_key" UNIQUE("business_id","id"),
	CONSTRAINT "sale_returns_number_key" UNIQUE("business_id","number"),
	CONSTRAINT "sale_returns_consistent" CHECK ("sale_returns"."total_minor" = "sale_returns"."net_minor" + "sale_returns"."tax_minor" and "sale_returns"."net_minor" >= 0 and "sale_returns"."tax_minor" >= 0 and "sale_returns"."cost_minor" >= 0 and "sale_returns"."refund_minor" between 0 and "sale_returns"."total_minor")
);
--> statement-breakpoint
CREATE TABLE "tax_rates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"name" text NOT NULL,
	"rate_milli" integer NOT NULL,
	"by_default" boolean DEFAULT false NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tax_rates_tenant_key" UNIQUE("business_id","id"),
	CONSTRAINT "tax_rates_rate_valid" CHECK ("tax_rates"."rate_milli" > 0 and "tax_rates"."rate_milli" <= 100000)
);
--> statement-breakpoint
ALTER TABLE "payments" DROP CONSTRAINT "payments_direction_consistent";--> statement-breakpoint
ALTER TABLE "purchases" ALTER COLUMN "supplier_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "is_demo" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "account_id" uuid;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "document_ref" text;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "return_id" uuid;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "account_id" uuid;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "reference" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "barcode" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "category_id" uuid;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "purchases" ADD COLUMN "reference" text;--> statement-breakpoint
ALTER TABLE "purchases" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "purchases" ADD COLUMN "voided_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "purchases" ADD COLUMN "voided_by" uuid;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "tax_lines" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "reference" text;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "unit_cost_minor" bigint;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "occurred_on" date;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "return_id" uuid;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD COLUMN "reverses_id" uuid;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_tenant_key" UNIQUE("business_id","id");--> statement-breakpoint
ALTER TABLE "sale_items" ADD CONSTRAINT "sale_items_tenant_key" UNIQUE("business_id","id");--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_tenant_key" UNIQUE("business_id","id");--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_reverses_key" UNIQUE("business_id","reverses_id");--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_reverses_fk" FOREIGN KEY ("business_id","reverses_id") REFERENCES "public"."stock_movements"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- ── Records made before this migration ──────────────────────────────────────

-- Every business starts with a cash box, a bank account and a working list of expense categories.
-- New businesses get the same from src/modules/defaults.ts.
INSERT INTO accounts (business_id, name, kind)
  SELECT b.id, v.name, v.kind::account_kind FROM businesses b CROSS JOIN (VALUES ('Cash', 'cash'), ('Bank', 'bank')) v(name, kind);
--> statement-breakpoint
INSERT INTO expense_categories (business_id, slug, name)
  SELECT b.id, v.slug, v.name FROM businesses b CROSS JOIN (VALUES
    ('transport', 'Transportation'), ('rent', 'Rent'), ('utilities', 'Utilities'), ('salaries', 'Staff costs'),
    ('maintenance', 'Repairs and maintenance'), ('marketing', 'Marketing'), ('packaging', 'Packaging'), ('supplies', 'Supplies'),
    ('taxes', 'Taxes and levies'), ('bank_charges', 'Bank charges'), ('other', 'Other')) v(slug, name);
--> statement-breakpoint
UPDATE payments p SET account_id = a.id FROM accounts a
  WHERE a.business_id = p.business_id AND a.kind = (CASE WHEN p.method = 'cash' THEN 'cash' ELSE 'bank' END)::account_kind;
--> statement-breakpoint
UPDATE expenses e SET account_id = a.id FROM accounts a
  WHERE a.business_id = e.business_id AND a.kind = (CASE WHEN e.method = 'cash' THEN 'cash' ELSE 'bank' END)::account_kind;
--> statement-breakpoint
-- The ledger stays append-only. The trigger steps aside only to fill the two columns that are new.
ALTER TABLE stock_movements DISABLE TRIGGER append_only;
--> statement-breakpoint
UPDATE stock_movements m SET
  occurred_on = coalesce(
    (SELECT s.occurred_on FROM sales s WHERE s.id = m.sale_id AND m.kind = 'sale'),
    (m.created_at AT TIME ZONE b.timezone)::date),
  unit_cost_minor = p.cost_price_minor
  FROM products p, businesses b WHERE p.id = m.product_id AND b.id = m.business_id;
--> statement-breakpoint
ALTER TABLE stock_movements ENABLE TRIGGER append_only;
--> statement-breakpoint
ALTER TABLE payments ALTER COLUMN account_id SET NOT NULL;
--> statement-breakpoint
ALTER TABLE expenses ALTER COLUMN account_id SET NOT NULL;
--> statement-breakpoint
ALTER TABLE stock_movements ALTER COLUMN occurred_on SET NOT NULL, ALTER COLUMN unit_cost_minor SET NOT NULL;
--> statement-breakpoint
-- Payments already tied to a sale settle that sale. Payments towards a customer's balance settle their oldest sales first.
INSERT INTO payment_allocations (business_id, payment_id, sale_id, amount_minor)
  SELECT business_id, id, sale_id, amount_minor FROM payments WHERE direction = 'in' AND sale_id IS NOT NULL;
--> statement-breakpoint
DO $$
DECLARE pay record; sale record; remaining bigint; part bigint;
BEGIN
  FOR pay IN SELECT * FROM payments WHERE direction = 'in' AND sale_id IS NULL AND status = 'posted' ORDER BY occurred_on, created_at LOOP
    remaining := pay.amount_minor;
    FOR sale IN
      SELECT s.id, s.total_minor - coalesce((SELECT sum(a.amount_minor) FROM payment_allocations a JOIN payments p ON p.id = a.payment_id AND p.status = 'posted' WHERE a.sale_id = s.id), 0) AS owed
      FROM sales s WHERE s.business_id = pay.business_id AND s.customer_id = pay.customer_id AND s.status = 'posted' ORDER BY s.occurred_on, s.number
    LOOP
      part := least(remaining, sale.owed);
      IF part > 0 THEN
        INSERT INTO payment_allocations (business_id, payment_id, sale_id, amount_minor) VALUES (pay.business_id, pay.id, sale.id, part);
        remaining := remaining - part;
      END IF;
    END LOOP;
  END LOOP;
END $$;
--> statement-breakpoint
ALTER TABLE "account_transfers" ADD CONSTRAINT "account_transfers_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_transfers" ADD CONSTRAINT "account_transfers_voided_by_users_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_transfers" ADD CONSTRAINT "account_transfers_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_transfers" ADD CONSTRAINT "account_transfers_from_fk" FOREIGN KEY ("business_id","from_account_id") REFERENCES "public"."accounts"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_transfers" ADD CONSTRAINT "account_transfers_to_fk" FOREIGN KEY ("business_id","to_account_id") REFERENCES "public"."accounts"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_categories" ADD CONSTRAINT "expense_categories_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_payment_fk" FOREIGN KEY ("business_id","payment_id") REFERENCES "public"."payments"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_sale_fk" FOREIGN KEY ("business_id","sale_id") REFERENCES "public"."sales"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_purchase_fk" FOREIGN KEY ("business_id","purchase_id") REFERENCES "public"."purchases"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_categories" ADD CONSTRAINT "product_categories_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_images" ADD CONSTRAINT "product_images_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_images" ADD CONSTRAINT "product_images_product_fk" FOREIGN KEY ("business_id","product_id") REFERENCES "public"."products"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_drafts" ADD CONSTRAINT "sale_drafts_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_drafts" ADD CONSTRAINT "sale_drafts_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_drafts" ADD CONSTRAINT "sale_drafts_sale_fk" FOREIGN KEY ("business_id","sale_id") REFERENCES "public"."sales"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_return_items" ADD CONSTRAINT "sale_return_items_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_return_items" ADD CONSTRAINT "sale_return_items_return_fk" FOREIGN KEY ("business_id","return_id") REFERENCES "public"."sale_returns"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_return_items" ADD CONSTRAINT "sale_return_items_sale_item_fk" FOREIGN KEY ("business_id","sale_item_id") REFERENCES "public"."sale_items"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_return_items" ADD CONSTRAINT "sale_return_items_product_fk" FOREIGN KEY ("business_id","product_id") REFERENCES "public"."products"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_returns" ADD CONSTRAINT "sale_returns_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_returns" ADD CONSTRAINT "sale_returns_voided_by_users_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_returns" ADD CONSTRAINT "sale_returns_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_returns" ADD CONSTRAINT "sale_returns_sale_fk" FOREIGN KEY ("business_id","sale_id") REFERENCES "public"."sales"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sale_returns" ADD CONSTRAINT "sale_returns_customer_fk" FOREIGN KEY ("business_id","customer_id") REFERENCES "public"."customers"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_rates" ADD CONSTRAINT "tax_rates_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "account_transfers_date_idx" ON "account_transfers" USING btree ("business_id","occurred_on");--> statement-breakpoint
CREATE UNIQUE INDEX "accounts_name_key" ON "accounts" USING btree ("business_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "expense_categories_name_key" ON "expense_categories" USING btree ("business_id",lower("name"));--> statement-breakpoint
CREATE INDEX "payment_allocations_payment_idx" ON "payment_allocations" USING btree ("business_id","payment_id");--> statement-breakpoint
CREATE INDEX "payment_allocations_sale_idx" ON "payment_allocations" USING btree ("business_id","sale_id");--> statement-breakpoint
CREATE INDEX "payment_allocations_purchase_idx" ON "payment_allocations" USING btree ("business_id","purchase_id");--> statement-breakpoint
CREATE UNIQUE INDEX "product_categories_name_key" ON "product_categories" USING btree ("business_id",lower("name"));--> statement-breakpoint
CREATE INDEX "product_images_product_idx" ON "product_images" USING btree ("business_id","product_id","created_at");--> statement-breakpoint
CREATE INDEX "sale_drafts_status_idx" ON "sale_drafts" USING btree ("business_id","status");--> statement-breakpoint
CREATE INDEX "sale_return_items_return_idx" ON "sale_return_items" USING btree ("business_id","return_id");--> statement-breakpoint
CREATE INDEX "sale_return_items_item_idx" ON "sale_return_items" USING btree ("business_id","sale_item_id");--> statement-breakpoint
CREATE INDEX "sale_returns_date_idx" ON "sale_returns" USING btree ("business_id","occurred_on");--> statement-breakpoint
CREATE INDEX "sale_returns_sale_idx" ON "sale_returns" USING btree ("business_id","sale_id");--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_account_fk" FOREIGN KEY ("business_id","account_id") REFERENCES "public"."accounts"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_category_fk" FOREIGN KEY ("business_id","category") REFERENCES "public"."expense_categories"("business_id","slug") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_return_fk" FOREIGN KEY ("business_id","return_id") REFERENCES "public"."sale_returns"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_account_fk" FOREIGN KEY ("business_id","account_id") REFERENCES "public"."accounts"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_category_fk" FOREIGN KEY ("business_id","category_id") REFERENCES "public"."product_categories"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_voided_by_users_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_return_fk" FOREIGN KEY ("business_id","return_id") REFERENCES "public"."sale_returns"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payments_account_idx" ON "payments" USING btree ("business_id","account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "products_barcode_key" ON "products" USING btree ("business_id","barcode") WHERE "products"."barcode" is not null;--> statement-breakpoint
CREATE INDEX "purchase_items_purchase_idx" ON "purchase_items" USING btree ("business_id","purchase_id");--> statement-breakpoint
CREATE INDEX "sale_items_product_idx" ON "sale_items" USING btree ("business_id","product_id");--> statement-breakpoint
CREATE INDEX "stock_movements_date_idx" ON "stock_movements" USING btree ("business_id","occurred_on");--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_direction_consistent" CHECK (case when "payments"."return_id" is not null then "payments"."direction" = 'out' and "payments"."sale_id" is not null and "payments"."supplier_id" is null and "payments"."purchase_id" is null when "payments"."direction" = 'in' then "payments"."supplier_id" is null and "payments"."purchase_id" is null else "payments"."customer_id" is null and "payments"."sale_id" is null end);
--> statement-breakpoint

-- ── Isolation and least privilege ───────────────────────────────────────────

SELECT app_secure_tenant_table(t) FROM unnest(ARRAY[
  'account_transfers', 'accounts', 'expense_categories', 'payment_allocations', 'product_categories', 'product_images',
  'sale_drafts', 'sale_return_items', 'sale_returns', 'tax_rates']::regclass[]) t;
--> statement-breakpoint
GRANT UPDATE ON accounts, expense_categories, product_categories, tax_rates, sale_drafts TO tillwise_app;
--> statement-breakpoint
-- Same rule as sales: once posted, only the void columns can change.
GRANT UPDATE (status, voided_at, voided_by, void_reason) ON sale_returns, account_transfers TO tillwise_app;
--> statement-breakpoint
GRANT UPDATE (voided_at, voided_by) ON purchases TO tillwise_app;
--> statement-breakpoint
-- A replaced picture is not a business record.
GRANT DELETE ON product_images TO tillwise_app;
--> statement-breakpoint

-- ── Balances ────────────────────────────────────────────────────────────────
-- Each rule for "what is owed" is written here once. security_invoker keeps row-level security in force.

CREATE VIEW sale_balances WITH (security_invoker = true) AS
  SELECT s.business_id, s.id AS sale_id, r.returned AS returned_minor, a.paid AS paid_minor, r.refunded AS refunded_minor,
    CASE WHEN s.status = 'posted' THEN s.total_minor - r.returned - a.paid + r.refunded ELSE 0 END AS outstanding_minor
  FROM sales s
  CROSS JOIN LATERAL (
    SELECT coalesce(sum(total_minor), 0)::bigint AS returned, coalesce(sum(refund_minor), 0)::bigint AS refunded
    FROM sale_returns WHERE business_id = s.business_id AND sale_id = s.id AND status = 'posted') r
  CROSS JOIN LATERAL (
    SELECT coalesce(sum(pa.amount_minor), 0)::bigint AS paid
    FROM payment_allocations pa JOIN payments p ON p.business_id = pa.business_id AND p.id = pa.payment_id
    WHERE pa.business_id = s.business_id AND pa.sale_id = s.id AND p.status = 'posted') a;
--> statement-breakpoint
CREATE VIEW purchase_balances WITH (security_invoker = true) AS
  SELECT u.business_id, u.id AS purchase_id, a.paid AS paid_minor,
    CASE WHEN u.status = 'received' THEN u.total_minor - a.paid ELSE 0 END AS outstanding_minor
  FROM purchases u
  CROSS JOIN LATERAL (
    SELECT coalesce(sum(pa.amount_minor), 0)::bigint AS paid
    FROM payment_allocations pa JOIN payments p ON p.business_id = pa.business_id AND p.id = pa.payment_id
    WHERE pa.business_id = u.business_id AND pa.purchase_id = u.id AND p.status = 'posted') a;
--> statement-breakpoint
CREATE VIEW customer_balances WITH (security_invoker = true) AS
  SELECT c.business_id, c.id AS customer_id, (
    (SELECT coalesce(sum(total_minor), 0) FROM sales WHERE business_id = c.business_id AND customer_id = c.id AND status = 'posted')
    - (SELECT coalesce(sum(total_minor), 0) FROM sale_returns WHERE business_id = c.business_id AND customer_id = c.id AND status = 'posted')
    - (SELECT coalesce(sum(CASE direction WHEN 'in' THEN amount_minor ELSE -amount_minor END), 0)
       FROM payments WHERE business_id = c.business_id AND customer_id = c.id AND status = 'posted')
  )::bigint AS balance_minor
  FROM customers c;
--> statement-breakpoint
CREATE VIEW supplier_balances WITH (security_invoker = true) AS
  SELECT s.business_id, s.id AS supplier_id, (
    (SELECT coalesce(sum(total_minor), 0) FROM purchases WHERE business_id = s.business_id AND supplier_id = s.id AND status = 'received')
    - (SELECT coalesce(sum(amount_minor), 0) FROM payments WHERE business_id = s.business_id AND supplier_id = s.id AND status = 'posted')
  )::bigint AS balance_minor
  FROM suppliers s;
--> statement-breakpoint
CREATE VIEW account_balances WITH (security_invoker = true) AS
  SELECT a.business_id, a.id AS account_id, (
    a.opening_balance_minor
    + (SELECT coalesce(sum(CASE direction WHEN 'in' THEN amount_minor ELSE -amount_minor END), 0)
       FROM payments WHERE business_id = a.business_id AND account_id = a.id AND status = 'posted')
    - (SELECT coalesce(sum(amount_minor), 0) FROM expenses WHERE business_id = a.business_id AND account_id = a.id AND status = 'posted')
    + (SELECT coalesce(sum(CASE WHEN to_account_id = a.id THEN amount_minor ELSE -amount_minor END), 0)
       FROM account_transfers WHERE business_id = a.business_id AND a.id IN (from_account_id, to_account_id) AND status = 'posted')
  )::bigint AS balance_minor
  FROM accounts a;
--> statement-breakpoint
GRANT SELECT ON sale_balances, purchase_balances, customer_balances, supplier_balances, account_balances TO tillwise_app;
