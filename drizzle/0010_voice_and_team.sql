CREATE TABLE "invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"business_id" uuid NOT NULL,
	"email" text NOT NULL,
	"role" "member_role" NOT NULL,
	"permissions" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" text DEFAULT 'sending' NOT NULL,
	"error" text,
	"workos_invitation_id" text,
	"invited_by" uuid NOT NULL,
	"accepted_by" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invitations_tenant_key" UNIQUE("business_id","id"),
	CONSTRAINT "invitations_status_valid" CHECK ("invitations"."status" in ('sending', 'sent', 'failed', 'accepted', 'declined', 'revoked')),
	CONSTRAINT "invitations_role_valid" CHECK ("invitations"."role" <> 'owner'),
	CONSTRAINT "invitations_email_lower" CHECK ("invitations"."email" = lower("invitations"."email"))
);
--> statement-breakpoint
CREATE TABLE "voice_use" (
	"day" date NOT NULL,
	"work" text NOT NULL,
	"total" integer NOT NULL,
	CONSTRAINT "voice_use_day_work_pk" PRIMARY KEY("day","work")
);
--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "permissions" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "workos_membership_id" text;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "removed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "removed_by" uuid;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_business_id_businesses_id_fk" FOREIGN KEY ("business_id") REFERENCES "public"."businesses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_invited_by_users_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_accepted_by_users_id_fk" FOREIGN KEY ("accepted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "invitations_open_key" ON "invitations" USING btree ("business_id","email") WHERE "invitations"."status" in ('sending', 'sent');--> statement-breakpoint
CREATE INDEX "invitations_email_idx" ON "invitations" USING btree ("email");--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_removed_by_users_id_fk" FOREIGN KEY ("removed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
SELECT app_secure_tenant_table('invitations');--> statement-breakpoint
GRANT UPDATE ("status", "error", "workos_invitation_id", "accepted_by", "expires_at", "updated_at") ON "invitations" TO tillwise_app;--> statement-breakpoint
-- Somebody who was removed sees nothing of the business from their very next request.
DROP POLICY own_memberships ON memberships;--> statement-breakpoint
CREATE POLICY own_memberships ON memberships FOR SELECT TO tillwise_app USING (user_id = app_user_id() AND removed_at IS NULL);--> statement-breakpoint
DROP POLICY own_businesses ON businesses;--> statement-breakpoint
CREATE POLICY own_businesses ON businesses FOR SELECT TO tillwise_app
  USING (EXISTS (SELECT 1 FROM memberships m WHERE m.business_id = businesses.id AND m.user_id = app_user_id() AND m.removed_at IS NULL));--> statement-breakpoint
-- What one signed-in person has been invited to, before they belong to the business. Matched on the address their identity
-- provider gave, never on one they typed.
CREATE FUNCTION app_invitations_for(p_user uuid) RETURNS TABLE (id uuid, business_id uuid, business_name text, is_demo boolean, role member_role, invited_by text, expires_at timestamptz, workos_invitation_id text, workos_organization_id text)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT i.id, i.business_id, b.name, b.is_demo, i.role, coalesce(inviter.name, inviter.email), i.expires_at, i.workos_invitation_id, b.workos_organization_id
  FROM public.users me
  JOIN public.invitations i ON i.email = lower(me.email)
  JOIN public.businesses b ON b.id = i.business_id
  JOIN public.users inviter ON inviter.id = i.invited_by
  WHERE me.id = p_user AND i.status = 'sent' AND i.expires_at > now()
    AND NOT EXISTS (SELECT 1 FROM public.memberships m WHERE m.business_id = i.business_id AND m.user_id = me.id AND m.removed_at IS NULL)
  ORDER BY i.created_at
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app_invitations_for(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_invitations_for(uuid) TO tillwise_app;--> statement-breakpoint
-- Belongs to the whole app, like paid_questions. The app can only ask the function below.
ALTER TABLE "voice_use" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY nobody ON "voice_use" TO tillwise_app USING (false) WITH CHECK (false);--> statement-breakpoint
-- Takes one of today's recordings or readings. Answers false, and counts nothing, once the day's limit is used up.
CREATE FUNCTION app_count_voice(p_work text, p_limit integer) RETURNS boolean
  LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  WITH taken AS (
    INSERT INTO public.voice_use AS v (day, work, total) SELECT (now() AT TIME ZONE 'UTC')::date, p_work, 1 WHERE p_limit > 0
    ON CONFLICT (day, work) DO UPDATE SET total = v.total + 1 WHERE v.total < p_limit
    RETURNING 1
  )
  SELECT EXISTS (SELECT 1 FROM taken)
$$;--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app_count_voice(text, integer) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_count_voice(text, integer) TO tillwise_app;
