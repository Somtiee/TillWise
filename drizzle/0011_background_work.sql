CREATE TABLE "task_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"task" text NOT NULL,
	"period" date NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"attempts" integer DEFAULT 1 NOT NULL,
	"started_by" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"result" jsonb,
	"error" text,
	CONSTRAINT "task_runs_key" UNIQUE("business_id","task","period"),
	CONSTRAINT "task_runs_status_valid" CHECK ("task_runs"."status" in ('running', 'done', 'failed')),
	CONSTRAINT "task_runs_started_by_valid" CHECK ("task_runs"."started_by" in ('schedule', 'person'))
);
--> statement-breakpoint
ALTER TABLE "task_runs" ADD CONSTRAINT "task_runs_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
SELECT app_secure_tenant_table('task_runs');--> statement-breakpoint
GRANT UPDATE ("status", "attempts", "started_by", "started_at", "finished_at", "result", "error") ON "task_runs" TO tillwise_app;--> statement-breakpoint
-- The scheduler starts with nobody signed in, and may not look into any business. This tells it which ones there are and who
-- owns them, nothing more. Everything after that is read as the owner, under the usual policies.
CREATE FUNCTION app_background_businesses() RETURNS TABLE (business_id uuid, owner_id uuid)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT b.id, m.user_id FROM public.businesses b
  JOIN public.memberships m ON m.business_id = b.id AND m.role = 'owner' AND m.removed_at IS NULL
  WHERE coalesce(b.preferences ->> 'background', 'on') <> 'off'
  ORDER BY b.created_at
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app_background_businesses() FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_background_businesses() TO tillwise_app;
