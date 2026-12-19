-- M13 Assets/Net Worth, M14 Credit Cards, M15 Scheduled Transactions, Demo User & Lifecycle Functions
ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS billing_cycle_day smallint,
  ADD COLUMN IF NOT EXISTS due_day smallint,
  ADD COLUMN IF NOT EXISTS credit_limit_minor bigint,
  ADD COLUMN IF NOT EXISTS include_in_net_worth boolean NOT NULL DEFAULT true;
--> statement-breakpoint
ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS onboarding_completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS low_balance_threshold_minor bigint;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS public.assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  name text NOT NULL,
  type text NOT NULL CHECK (type IN ('fd', 'mutual_fund', 'stock', 'gold', 'property', 'epf', 'ppf', 'other')),
  institution text,
  current_value_minor bigint NOT NULL CHECK (current_value_minor >= 0),
  currency char(3) NOT NULL DEFAULT 'INR',
  as_of date NOT NULL,
  notes text,
  archived_at timestamptz
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS public.asset_valuations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  asset_id uuid NOT NULL REFERENCES public.assets(id) ON DELETE CASCADE,
  value_minor bigint NOT NULL CHECK (value_minor >= 0),
  as_of date NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS public.net_worth_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  month date NOT NULL,
  assets_minor bigint NOT NULL,
  liabilities_minor bigint NOT NULL,
  breakdown jsonb
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS uq_net_worth_snapshots_user_month ON public.net_worth_snapshots (user_id, month);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS public.scheduled_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  name text NOT NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  direction public.transaction_direction NOT NULL,
  category_id uuid REFERENCES public.categories(id) ON DELETE SET NULL,
  frequency text NOT NULL CHECK (frequency IN ('weekly', 'monthly', 'yearly')),
  day_of_month integer,
  next_run date NOT NULL,
  end_date date,
  active boolean NOT NULL DEFAULT true
);
--> statement-breakpoint
ALTER TABLE public.assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asset_valuations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.net_worth_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scheduled_transactions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.assets,
  public.asset_valuations,
  public.net_worth_snapshots,
  public.scheduled_transactions
TO finpilot_app;
--> statement-breakpoint
DROP POLICY IF EXISTS assets_select_own ON public.assets;
DROP POLICY IF EXISTS assets_insert_own ON public.assets;
DROP POLICY IF EXISTS assets_update_own ON public.assets;
DROP POLICY IF EXISTS assets_delete_own ON public.assets;
CREATE POLICY assets_select_own ON public.assets FOR SELECT TO finpilot_app USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);
CREATE POLICY assets_insert_own ON public.assets FOR INSERT TO finpilot_app WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);
CREATE POLICY assets_update_own ON public.assets FOR UPDATE TO finpilot_app USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid) WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);
CREATE POLICY assets_delete_own ON public.assets FOR DELETE TO finpilot_app USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);
--> statement-breakpoint
DROP POLICY IF EXISTS asset_valuations_own ON public.asset_valuations;
CREATE POLICY asset_valuations_own ON public.asset_valuations FOR ALL TO finpilot_app
USING (EXISTS (SELECT 1 FROM public.assets a WHERE a.id = asset_valuations.asset_id AND a.user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid))
WITH CHECK (EXISTS (SELECT 1 FROM public.assets a WHERE a.id = asset_valuations.asset_id AND a.user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid));
--> statement-breakpoint
DROP POLICY IF EXISTS net_worth_snapshots_own ON public.net_worth_snapshots;
CREATE POLICY net_worth_snapshots_own ON public.net_worth_snapshots FOR ALL TO finpilot_app
USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);
--> statement-breakpoint
DROP POLICY IF EXISTS scheduled_transactions_own ON public.scheduled_transactions;
CREATE POLICY scheduled_transactions_own ON public.scheduled_transactions FOR ALL TO finpilot_app
USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.auth_create_demo_user(
  p_email text,
  p_password_hash text,
  p_full_name text
)
RETURNS TABLE (
  user_id uuid,
  email text,
  full_name text,
  role text,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_user_id uuid;
  v_email text;
  v_full_name text;
  v_role text;
  v_created_at timestamptz;
BEGIN
  INSERT INTO public.users (email, password_hash, full_name, role, is_demo, email_verified_at)
  VALUES (pg_catalog.btrim(p_email)::public.citext, p_password_hash, p_full_name, 'user', true, now())
  RETURNING id, email::text, full_name, role, created_at
  INTO v_user_id, v_email, v_full_name, v_role, v_created_at;

  PERFORM pg_catalog.set_config('app.current_user_id', v_user_id::text, true);
  INSERT INTO public.user_profiles (user_id, monthly_income_minor, currency, locale, timezone, tax_regime, onboarding_completed_at)
  VALUES (v_user_id, 12500000, 'INR', 'en-IN', 'Asia/Kolkata', 'new', now());

  RETURN QUERY SELECT v_user_id, v_email, v_full_name, v_role, v_created_at;
END;
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.auth_create_demo_user(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_create_demo_user(text, text, text) TO finpilot_app;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.auth_delete_user_account(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_deleted integer;
BEGIN
  DELETE FROM public.users WHERE id = p_user_id;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted > 0;
END;
$function$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.auth_delete_user_account(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.auth_delete_user_account(uuid) TO finpilot_app;
