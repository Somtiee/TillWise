-- Tenant isolation and least privilege for the runtime role `tillwise_app`.
-- scripts/migrate.ts creates that role before running migrations.
--
-- The runtime sets app.business_id and app.user_id with set_config(..., is_local => true) inside
-- each transaction (src/db/tenant.ts). Unset settings match no rows, so a query that forgets its
-- tenant returns nothing instead of leaking.

CREATE FUNCTION app_business_id() RETURNS uuid LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.business_id', true), '')::uuid $$;
--> statement-breakpoint
CREATE FUNCTION app_user_id() RETURNS uuid LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;
--> statement-breakpoint

-- Call this for every new table that has a business_id. tests/isolation.test.ts fails if one is missed.
CREATE FUNCTION app_secure_tenant_table(target regclass) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', target);
  EXECUTE format(
    'CREATE POLICY tenant_isolation ON %s TO tillwise_app USING (business_id = app_business_id()) WITH CHECK (business_id = app_business_id())',
    target);
  EXECUTE format('GRANT SELECT, INSERT ON %s TO tillwise_app', target);
END $$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app_secure_tenant_table(regclass) FROM PUBLIC;
--> statement-breakpoint
DO $$
DECLARE t regclass;
BEGIN
  FOR t IN
    SELECT c.oid::regclass FROM pg_class c
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'business_id' AND NOT a.attisdropped
    WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace
  LOOP
    PERFORM app_secure_tenant_table(t);
  END LOOP;
END $$;
--> statement-breakpoint

-- A signed-in user may see their own memberships before a business is selected.
CREATE POLICY own_memberships ON memberships FOR SELECT TO tillwise_app USING (user_id = app_user_id());
--> statement-breakpoint
ALTER TABLE businesses ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON businesses TO tillwise_app
  USING (id = app_business_id()) WITH CHECK (id = app_business_id());
--> statement-breakpoint
CREATE POLICY own_businesses ON businesses FOR SELECT TO tillwise_app
  USING (EXISTS (SELECT 1 FROM memberships m WHERE m.business_id = businesses.id AND m.user_id = app_user_id()));
--> statement-breakpoint
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY visible_users ON users FOR SELECT TO tillwise_app
  USING (id = app_user_id()
    OR EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = users.id AND m.business_id = app_business_id()));
--> statement-breakpoint
GRANT SELECT, INSERT ON businesses TO tillwise_app;
--> statement-breakpoint
GRANT SELECT ON users TO tillwise_app;
--> statement-breakpoint

-- Sign-in happens before any tenant or user id is known, so it goes through this one function.
CREATE FUNCTION app_upsert_user(p_workos_user_id text, p_email text, p_name text) RETURNS uuid
  LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  INSERT INTO public.users (workos_user_id, email, name) VALUES (p_workos_user_id, p_email, p_name)
  ON CONFLICT (workos_user_id) DO UPDATE SET email = excluded.email, name = coalesce(excluded.name, public.users.name)
  RETURNING id
$$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION app_upsert_user(text, text, text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_upsert_user(text, text, text) TO tillwise_app;
--> statement-breakpoint

-- Reference data may be edited.
GRANT UPDATE ON businesses, memberships, customers, suppliers, products, documents, quotations,
  conversations, counters TO tillwise_app;
--> statement-breakpoint
-- Posted money can only change status. Amounts, dates and parties are immutable for the app.
GRANT UPDATE (status, voided_at, voided_by, void_reason) ON sales, payments, expenses TO tillwise_app;
--> statement-breakpoint
GRANT UPDATE (status, received_on, void_reason) ON purchases TO tillwise_app;
--> statement-breakpoint
-- What was asked for can never be altered after the fact, only decided.
GRANT UPDATE (status, decided_by, decided_at, decision_note, result) ON approvals TO tillwise_app;
--> statement-breakpoint
GRANT UPDATE (outcome) ON command_executions TO tillwise_app;
--> statement-breakpoint
GRANT UPDATE (read_at) ON notifications TO tillwise_app;
--> statement-breakpoint
GRANT DELETE ON memories TO tillwise_app;
--> statement-breakpoint

-- Audit history and the stock ledger are append-only for every role, including the owner.
CREATE FUNCTION app_reject_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
END $$;
--> statement-breakpoint
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON audit_events FOR EACH ROW EXECUTE FUNCTION app_reject_change();
--> statement-breakpoint
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON stock_movements FOR EACH ROW EXECUTE FUNCTION app_reject_change();
