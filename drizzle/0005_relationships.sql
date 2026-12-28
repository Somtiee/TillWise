-- Richer customer and supplier profiles, quotations with comparison fields,
-- purchase orders that track partial deliveries, and a business reminder centre.

CREATE TYPE "public"."party_status" AS ENUM('active', 'inactive');--> statement-breakpoint
CREATE TYPE "public"."purchase_order_status" AS ENUM('draft', 'approved', 'sent', 'partial', 'received', 'closed', 'voided');--> statement-breakpoint
CREATE TYPE "public"."reminder_kind" AS ENUM('follow_up', 'overdue_receivable', 'supplier_payable', 'delivery', 'approval', 'generic');--> statement-breakpoint

ALTER TABLE "customers"
  ADD COLUMN "contact_person" text,
  ADD COLUMN "address" text,
  ADD COLUMN "category" text,
  ADD COLUMN "tags" text[] NOT NULL DEFAULT ARRAY[]::text[],
  ADD COLUMN "status" "party_status" NOT NULL DEFAULT 'active',
  ADD COLUMN "terms_days" integer NOT NULL DEFAULT 0;
--> statement-breakpoint

ALTER TABLE "suppliers"
  ADD COLUMN "contact_person" text,
  ADD COLUMN "address" text,
  ADD COLUMN "category" text,
  ADD COLUMN "payment_terms" text,
  ADD COLUMN "status" "party_status" NOT NULL DEFAULT 'active';
--> statement-breakpoint

ALTER TABLE "quotations"
  ADD COLUMN "delivery_fee_minor" bigint NOT NULL DEFAULT 0,
  ADD COLUMN "delivery_days" integer,
  ADD COLUMN "payment_terms" text,
  ADD COLUMN "conditions" text,
  ADD COLUMN "created_by" uuid;
--> statement-breakpoint
ALTER TABLE "quotations"
  ADD CONSTRAINT "quotations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint

ALTER TABLE "quotation_items"
  ADD COLUMN "position" integer NOT NULL DEFAULT 0,
  ADD COLUMN "unit" text NOT NULL DEFAULT 'unit';
--> statement-breakpoint

CREATE TABLE "purchase_orders" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "business_id" uuid NOT NULL,
  "number" integer NOT NULL,
  "supplier_id" uuid NOT NULL,
  "quotation_id" uuid,
  "status" "purchase_order_status" NOT NULL DEFAULT 'draft',
  "ordered_on" date NOT NULL,
  "expected_on" date,
  "delivery_fee_minor" bigint NOT NULL DEFAULT 0,
  "payment_terms" text,
  "note" text,
  "total_minor" bigint NOT NULL,
  "approved_at" timestamp with time zone,
  "approved_by" uuid,
  "sent_at" timestamp with time zone,
  "closed_at" timestamp with time zone,
  "voided_at" timestamp with time zone,
  "voided_by" uuid,
  "void_reason" text,
  "created_by" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "purchase_orders_tenant_key" UNIQUE ("business_id","id"),
  CONSTRAINT "purchase_orders_number_key" UNIQUE ("business_id","number"),
  CONSTRAINT "purchase_orders_total_positive" CHECK ("total_minor" >= 0)
);
--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_voided_by_users_id_fk" FOREIGN KEY ("voided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_supplier_fk" FOREIGN KEY ("business_id","supplier_id") REFERENCES "public"."suppliers"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_quotation_fk" FOREIGN KEY ("business_id","quotation_id") REFERENCES "public"."quotations"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint

CREATE TABLE "purchase_order_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "business_id" uuid NOT NULL,
  "order_id" uuid NOT NULL,
  "position" integer NOT NULL DEFAULT 0,
  "product_id" uuid NOT NULL,
  "ordered_milli" bigint NOT NULL,
  "unit_cost_minor" bigint NOT NULL,
  "line_total_minor" bigint NOT NULL,
  "received_milli" bigint NOT NULL DEFAULT 0,
  CONSTRAINT "purchase_order_items_valid" CHECK ("ordered_milli" > 0 and "unit_cost_minor" >= 0 and "received_milli" >= 0)
);
--> statement-breakpoint
ALTER TABLE "purchase_order_items" ADD CONSTRAINT "purchase_order_items_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_items" ADD CONSTRAINT "purchase_order_items_order_fk" FOREIGN KEY ("business_id","order_id") REFERENCES "public"."purchase_orders"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_items" ADD CONSTRAINT "purchase_order_items_product_fk" FOREIGN KEY ("business_id","product_id") REFERENCES "public"."products"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "purchase_order_items_order_idx" ON "purchase_order_items" USING btree ("business_id","order_id");--> statement-breakpoint

ALTER TABLE "purchases"
  ADD COLUMN "order_id" uuid;
--> statement-breakpoint
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_order_fk" FOREIGN KEY ("business_id","order_id") REFERENCES "public"."purchase_orders"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint

CREATE TABLE "reminders" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "business_id" uuid NOT NULL,
  "kind" "reminder_kind" NOT NULL,
  "title" text NOT NULL,
  "note" text,
  "due_on" date NOT NULL,
  "customer_id" uuid,
  "supplier_id" uuid,
  "sale_id" uuid,
  "purchase_id" uuid,
  "order_id" uuid,
  "done_at" timestamp with time zone,
  "done_by" uuid,
  "created_by" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_done_by_users_id_fk" FOREIGN KEY ("done_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_customer_fk" FOREIGN KEY ("business_id","customer_id") REFERENCES "public"."customers"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_supplier_fk" FOREIGN KEY ("business_id","supplier_id") REFERENCES "public"."suppliers"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_sale_fk" FOREIGN KEY ("business_id","sale_id") REFERENCES "public"."sales"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_purchase_fk" FOREIGN KEY ("business_id","purchase_id") REFERENCES "public"."purchases"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminders" ADD CONSTRAINT "reminders_order_fk" FOREIGN KEY ("business_id","order_id") REFERENCES "public"."purchase_orders"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reminders_due_idx" ON "reminders" USING btree ("business_id","due_on");--> statement-breakpoint
CREATE INDEX "reminders_customer_idx" ON "reminders" USING btree ("business_id","customer_id");--> statement-breakpoint
CREATE INDEX "reminders_supplier_idx" ON "reminders" USING btree ("business_id","supplier_id");--> statement-breakpoint

SELECT app_secure_tenant_table(t) FROM unnest(ARRAY[
  'purchase_orders', 'purchase_order_items', 'reminders'
]::regclass[]) t;
--> statement-breakpoint

GRANT UPDATE ON customers, suppliers TO tillwise_app;--> statement-breakpoint
GRANT UPDATE ON quotations, quotation_items TO tillwise_app;--> statement-breakpoint
GRANT UPDATE (status, approved_at, approved_by, sent_at, closed_at, voided_at, voided_by, void_reason, note, expected_on, delivery_fee_minor, payment_terms) ON purchase_orders TO tillwise_app;--> statement-breakpoint
GRANT UPDATE (received_milli) ON purchase_order_items TO tillwise_app;--> statement-breakpoint
GRANT UPDATE (done_at, done_by, note) ON reminders TO tillwise_app;
--> statement-breakpoint
GRANT DELETE ON reminders TO tillwise_app;--> statement-breakpoint

-- A payable view: for a supplier, what the business owes = received purchases - paid.
-- customer_balances / supplier_balances already give the running figure; add age buckets.

CREATE VIEW sale_ageing WITH (security_invoker = true) AS
  SELECT s.business_id, s.customer_id, s.id AS sale_id, s.number, s.occurred_on,
    CASE WHEN s.status = 'posted' THEN sb.outstanding_minor ELSE 0 END AS outstanding_minor,
    (current_date - s.occurred_on)::integer AS days_old,
    CASE
      WHEN current_date - s.occurred_on <= 0 THEN 'current'
      WHEN current_date - s.occurred_on <= 30 THEN '1-30'
      WHEN current_date - s.occurred_on <= 60 THEN '31-60'
      WHEN current_date - s.occurred_on <= 90 THEN '61-90'
      ELSE 'over-90'
    END AS bucket
  FROM sales s
  JOIN sale_balances sb ON sb.business_id = s.business_id AND sb.sale_id = s.id
  WHERE s.customer_id IS NOT NULL AND s.status = 'posted' AND sb.outstanding_minor > 0;
--> statement-breakpoint

CREATE VIEW purchase_ageing WITH (security_invoker = true) AS
  SELECT u.business_id, u.supplier_id, u.id AS purchase_id, u.number, u.received_on, u.ordered_on,
    CASE WHEN u.status = 'received' THEN pb.outstanding_minor ELSE 0 END AS outstanding_minor,
    (current_date - coalesce(u.received_on, u.ordered_on))::integer AS days_old,
    CASE
      WHEN current_date - coalesce(u.received_on, u.ordered_on) <= 0 THEN 'current'
      WHEN current_date - coalesce(u.received_on, u.ordered_on) <= 30 THEN '1-30'
      WHEN current_date - coalesce(u.received_on, u.ordered_on) <= 60 THEN '31-60'
      WHEN current_date - coalesce(u.received_on, u.ordered_on) <= 90 THEN '61-90'
      ELSE 'over-90'
    END AS bucket
  FROM purchases u
  JOIN purchase_balances pb ON pb.business_id = u.business_id AND pb.purchase_id = u.id
  WHERE u.supplier_id IS NOT NULL AND u.status = 'received' AND pb.outstanding_minor > 0;
--> statement-breakpoint

GRANT SELECT ON sale_ageing, purchase_ageing TO tillwise_app;
--> statement-breakpoint
