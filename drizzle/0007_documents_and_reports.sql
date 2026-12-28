CREATE TYPE "public"."import_status" AS ENUM('draft', 'imported', 'discarded');--> statement-breakpoint
CREATE TABLE "business_logos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"mime_type" text NOT NULL,
	"bytes" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "document_categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "document_categories_tenant_key" UNIQUE("business_id","id")
);
--> statement-breakpoint
CREATE TABLE "document_extractions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"reviewed" boolean NOT NULL,
	"method" text NOT NULL,
	"fields" jsonb NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "document_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"sale_id" uuid,
	"purchase_id" uuid,
	"order_id" uuid,
	"quotation_id" uuid,
	"expense_id" uuid,
	"product_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_at" timestamp with time zone,
	"removed_by" uuid,
	CONSTRAINT "document_links_one_record" CHECK (num_nonnulls("document_links"."sale_id", "document_links"."purchase_id", "document_links"."order_id", "document_links"."quotation_id", "document_links"."expense_id", "document_links"."product_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "import_rows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"import_id" uuid NOT NULL,
	"row_number" integer NOT NULL,
	"outcome" text NOT NULL,
	"kind" text NOT NULL,
	"fingerprint" text,
	"record_type" text,
	"record_id" uuid,
	"note" text,
	CONSTRAINT "import_rows_row_key" UNIQUE("business_id","import_id","row_number"),
	CONSTRAINT "import_rows_outcome_valid" CHECK ("import_rows"."outcome" in ('created', 'updated', 'duplicate', 'excluded'))
);
--> statement-breakpoint
CREATE TABLE "imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"status" "import_status" DEFAULT 'draft' NOT NULL,
	"sheets" jsonb NOT NULL,
	"settings" jsonb NOT NULL,
	"summary" jsonb,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"imported_at" timestamp with time zone,
	"imported_by" uuid,
	CONSTRAINT "imports_tenant_key" UNIQUE("business_id","id")
);
--> statement-breakpoint
ALTER TABLE "documents" ALTER COLUMN "status" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "documents" ALTER COLUMN "status" SET DEFAULT 'uploading'::text;--> statement-breakpoint
DROP TYPE "public"."document_status";--> statement-breakpoint
CREATE TYPE "public"."document_status" AS ENUM('uploading', 'uploaded', 'queued', 'processing', 'awaiting_review', 'approved', 'linked', 'failed');--> statement-breakpoint
ALTER TABLE "documents" ALTER COLUMN "status" SET DEFAULT 'uploading'::"public"."document_status";--> statement-breakpoint
ALTER TABLE "documents" ALTER COLUMN "status" SET DATA TYPE "public"."document_status" USING "status"::"public"."document_status";--> statement-breakpoint
DROP INDEX "documents_box_file_key";--> statement-breakpoint
ALTER TABLE "documents" ALTER COLUMN "kind" SET DEFAULT 'general';--> statement-breakpoint
ALTER TABLE "expenses" ALTER COLUMN "account_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "payments" ALTER COLUMN "account_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "reports" ALTER COLUMN "period_start" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "reports" ALTER COLUMN "period_end" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "phone" text;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "email" text;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "tax_number" text;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "category_id" uuid;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "storage_provider" text;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "storage_id" text;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "origin" text DEFAULT 'uploaded' NOT NULL;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "document_date" date;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "reference" text;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "customer_id" uuid;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "supplier_id" uuid;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "imported" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "imported" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "reference" text NOT NULL;--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "revision" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "title" text NOT NULL;--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "subject_id" uuid;--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "request" jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "reports" ADD COLUMN "content_hash" text NOT NULL;--> statement-breakpoint
ALTER TABLE "sales" ADD COLUMN "imported" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "business_logos" ADD CONSTRAINT "business_logos_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_categories" ADD CONSTRAINT "document_categories_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_extractions" ADD CONSTRAINT "document_extractions_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_extractions" ADD CONSTRAINT "document_extractions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_extractions" ADD CONSTRAINT "document_extractions_document_fk" FOREIGN KEY ("business_id","document_id") REFERENCES "public"."documents"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_links" ADD CONSTRAINT "document_links_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_links" ADD CONSTRAINT "document_links_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_links" ADD CONSTRAINT "document_links_removed_by_users_id_fk" FOREIGN KEY ("removed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_links" ADD CONSTRAINT "document_links_document_fk" FOREIGN KEY ("business_id","document_id") REFERENCES "public"."documents"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_links" ADD CONSTRAINT "document_links_sale_fk" FOREIGN KEY ("business_id","sale_id") REFERENCES "public"."sales"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_links" ADD CONSTRAINT "document_links_purchase_fk" FOREIGN KEY ("business_id","purchase_id") REFERENCES "public"."purchases"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_links" ADD CONSTRAINT "document_links_order_fk" FOREIGN KEY ("business_id","order_id") REFERENCES "public"."purchase_orders"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_links" ADD CONSTRAINT "document_links_quotation_fk" FOREIGN KEY ("business_id","quotation_id") REFERENCES "public"."quotations"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_tenant_key" UNIQUE("business_id","id");--> statement-breakpoint
ALTER TABLE "document_links" ADD CONSTRAINT "document_links_expense_fk" FOREIGN KEY ("business_id","expense_id") REFERENCES "public"."expenses"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_links" ADD CONSTRAINT "document_links_product_fk" FOREIGN KEY ("business_id","product_id") REFERENCES "public"."products"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_import_fk" FOREIGN KEY ("business_id","import_id") REFERENCES "public"."imports"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_imported_by_users_id_fk" FOREIGN KEY ("imported_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "imports" ADD CONSTRAINT "imports_document_fk" FOREIGN KEY ("business_id","document_id") REFERENCES "public"."documents"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "business_logos_business_idx" ON "business_logos" USING btree ("business_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "document_categories_name_key" ON "document_categories" USING btree ("business_id",lower("name"));--> statement-breakpoint
CREATE INDEX "document_extractions_document_idx" ON "document_extractions" USING btree ("business_id","document_id","created_at");--> statement-breakpoint
CREATE INDEX "document_links_document_idx" ON "document_links" USING btree ("business_id","document_id");--> statement-breakpoint
CREATE UNIQUE INDEX "document_links_live_key" ON "document_links" USING btree ("business_id","document_id",coalesce("sale_id", "purchase_id", "order_id", "quotation_id", "expense_id", "product_id")) WHERE "document_links"."removed_at" is null;--> statement-breakpoint
CREATE INDEX "import_rows_fingerprint_idx" ON "import_rows" USING btree ("business_id","kind","fingerprint");--> statement-breakpoint
CREATE INDEX "imports_status_idx" ON "imports" USING btree ("business_id","status","updated_at");--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_category_fk" FOREIGN KEY ("business_id","category_id") REFERENCES "public"."document_categories"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_customer_fk" FOREIGN KEY ("business_id","customer_id") REFERENCES "public"."customers"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_supplier_fk" FOREIGN KEY ("business_id","supplier_id") REFERENCES "public"."suppliers"("business_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "documents_storage_key" ON "documents" USING btree ("storage_provider","storage_id") WHERE "documents"."storage_id" is not null;--> statement-breakpoint
CREATE INDEX "documents_hash_idx" ON "documents" USING btree ("business_id","sha256");--> statement-breakpoint
CREATE INDEX "documents_created_idx" ON "documents" USING btree ("business_id","created_at");--> statement-breakpoint
CREATE INDEX "documents_customer_idx" ON "documents" USING btree ("business_id","customer_id");--> statement-breakpoint
CREATE INDEX "documents_supplier_idx" ON "documents" USING btree ("business_id","supplier_id");--> statement-breakpoint
CREATE INDEX "reports_created_idx" ON "reports" USING btree ("business_id","created_at");--> statement-breakpoint
CREATE INDEX "reports_subject_idx" ON "reports" USING btree ("business_id","subject_id");--> statement-breakpoint
ALTER TABLE "documents" DROP COLUMN "box_file_id";--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_reference_key" UNIQUE("business_id","reference","revision");--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_category_consistent" CHECK (("documents"."kind" = 'custom') = ("documents"."category_id" is not null));--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_storage_consistent" CHECK (("documents"."storage_provider" is null) = ("documents"."storage_id" is null));--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_origin_valid" CHECK ("documents"."origin" in ('uploaded', 'generated'));--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_account_known" CHECK (("expenses"."account_id" is null) = "expenses"."imported");--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_account_known" CHECK (("payments"."account_id" is null) = "payments"."imported");--> statement-breakpoint
SELECT app_secure_tenant_table('business_logos');--> statement-breakpoint
SELECT app_secure_tenant_table('document_categories');--> statement-breakpoint
SELECT app_secure_tenant_table('document_extractions');--> statement-breakpoint
SELECT app_secure_tenant_table('document_links');--> statement-breakpoint
SELECT app_secure_tenant_table('imports');--> statement-breakpoint
SELECT app_secure_tenant_table('import_rows');--> statement-breakpoint
-- What a file is (its bytes, hash, type, original name and who added it) can never be changed once it is recorded.
REVOKE UPDATE ON "documents" FROM tillwise_app;--> statement-breakpoint
GRANT UPDATE ("title", "kind", "category_id", "status", "error", "storage_provider", "storage_id", "document_date", "reference", "notes", "customer_id", "supplier_id", "archived_at", "updated_at") ON "documents" TO tillwise_app;--> statement-breakpoint
GRANT UPDATE ("name") ON "document_categories" TO tillwise_app;--> statement-breakpoint
GRANT UPDATE ("removed_at", "removed_by") ON "document_links" TO tillwise_app;--> statement-breakpoint
GRANT UPDATE ("status", "settings", "summary", "updated_at", "imported_at", "imported_by") ON "imports" TO tillwise_app;--> statement-breakpoint
-- A report keeps the figures it was made with. Only the filed copy can be added afterwards.
GRANT UPDATE ("document_id") ON "reports" TO tillwise_app;
