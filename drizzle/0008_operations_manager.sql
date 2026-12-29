CREATE TABLE "paid_questions" (
	"day" date PRIMARY KEY NOT NULL,
	"total" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "approvals" ADD COLUMN "preview" jsonb;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "engine" text DEFAULT 'model' NOT NULL;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "shown" jsonb;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_engine_known" CHECK ("messages"."engine" in ('model', 'records', 'test'));--> statement-breakpoint
-- Belongs to the whole app, not to a business. The app cannot read or write it, only ask the function below.
ALTER TABLE "paid_questions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY nobody ON "paid_questions" TO tillwise_app USING (false) WITH CHECK (false);--> statement-breakpoint
-- Takes one of today's questions. Answers false, and counts nothing, once the day's limit is used up.
CREATE FUNCTION app_count_paid_question(p_limit integer) RETURNS boolean
  LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  WITH taken AS (
    INSERT INTO public.paid_questions AS q (day, total) SELECT (now() AT TIME ZONE 'UTC')::date, 1 WHERE p_limit > 0
    ON CONFLICT (day) DO UPDATE SET total = q.total + 1 WHERE q.total < p_limit
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM taken)
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app_count_paid_question(integer) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_count_paid_question(integer) TO tillwise_app;
