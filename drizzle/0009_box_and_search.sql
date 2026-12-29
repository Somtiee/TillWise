CREATE TABLE "connection_activity" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"operation" text NOT NULL,
	"succeeded" integer DEFAULT 0 NOT NULL,
	"last_ok_at" timestamp with time zone,
	"last_error" text,
	"last_error_at" timestamp with time zone,
	CONSTRAINT "connection_activity_key" UNIQUE("business_id","provider","operation")
);
--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "search_status" text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "search_error" text;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "search_parts" integer;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "search_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "connection_activity" ADD CONSTRAINT "connection_activity_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_search_status_valid" CHECK ("documents"."search_status" in ('pending', 'processing', 'indexed', 'stale', 'failed'));--> statement-breakpoint
SELECT app_secure_tenant_table('connection_activity');--> statement-breakpoint
GRANT UPDATE ("succeeded", "last_ok_at", "last_error", "last_error_at") ON "connection_activity" TO tillwise_app;--> statement-breakpoint
GRANT UPDATE ("search_status", "search_error", "search_parts", "search_at") ON "documents" TO tillwise_app;
