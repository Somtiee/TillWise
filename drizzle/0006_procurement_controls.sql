-- Corrections to procurement: unit conversion on quotations, the supplier's invoice as its own step,
-- a reason for closing an order, and customer enquiries and complaints.

ALTER TABLE "quotation_items" ADD COLUMN "base_milli" bigint;--> statement-breakpoint
ALTER TABLE "quotation_items" ADD CONSTRAINT "quotation_items_base_positive" CHECK ("base_milli" > 0);--> statement-breakpoint
UPDATE "quotation_items" i SET "base_milli" = 1000 FROM "products" p
  WHERE p.business_id = i.business_id AND p.id = i.product_id AND lower(trim(p.unit)) = lower(trim(i.unit));--> statement-breakpoint

ALTER TABLE "purchase_orders" ADD COLUMN "close_reason" text;--> statement-breakpoint
GRANT UPDATE ("close_reason") ON "purchase_orders" TO tillwise_app;--> statement-breakpoint

ALTER TABLE "purchases"
  ADD COLUMN "invoiced_on" date,
  ADD COLUMN "due_on" date,
  ADD COLUMN "invoice_total_minor" bigint;--> statement-breakpoint
ALTER TABLE "purchases" ADD CONSTRAINT "purchases_invoice_total_positive" CHECK ("invoice_total_minor" >= 0);--> statement-breakpoint
GRANT UPDATE ("reference", "invoiced_on", "due_on", "invoice_total_minor") ON "purchases" TO tillwise_app;--> statement-breakpoint

CREATE TYPE "public"."customer_case_kind" AS ENUM('enquiry', 'complaint');--> statement-breakpoint
CREATE TYPE "public"."customer_case_status" AS ENUM('open', 'resolved');--> statement-breakpoint
CREATE TABLE "customer_cases" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "business_id" uuid NOT NULL,
  "customer_id" uuid NOT NULL,
  "kind" "customer_case_kind" NOT NULL,
  "subject" text NOT NULL,
  "details" text,
  "status" "customer_case_status" NOT NULL DEFAULT 'open',
  "resolution" text,
  "resolved_at" timestamp with time zone,
  "resolved_by" uuid,
  "created_by" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "customer_cases" ADD CONSTRAINT "customer_cases_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_cases" ADD CONSTRAINT "customer_cases_resolved_by_users_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_cases" ADD CONSTRAINT "customer_cases_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_cases" ADD CONSTRAINT "customer_cases_customer_fk" FOREIGN KEY ("business_id","customer_id") REFERENCES "public"."customers"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "customer_cases_customer_idx" ON "customer_cases" USING btree ("business_id","customer_id");--> statement-breakpoint
SELECT app_secure_tenant_table('customer_cases');--> statement-breakpoint
GRANT UPDATE ("status", "resolution", "resolved_at", "resolved_by") ON "customer_cases" TO tillwise_app;--> statement-breakpoint

-- Debt age is now worked out in the business's own time zone, from its own payment terms.
DROP VIEW "sale_ageing";--> statement-breakpoint
DROP VIEW "purchase_ageing";
