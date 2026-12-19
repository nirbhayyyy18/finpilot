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
  INSERT INTO public.users AS u (email, password_hash, full_name, role, is_demo, email_verified_at)
  VALUES (pg_catalog.btrim(p_email)::public.citext, p_password_hash, p_full_name, 'user', true, now())
  RETURNING u.id, u.email::text, u.full_name, u.role, u.created_at
  INTO v_user_id, v_email, v_full_name, v_role, v_created_at;

  PERFORM pg_catalog.set_config('app.current_user_id', v_user_id::text, true);
  INSERT INTO public.user_profiles (user_id, monthly_income_minor, currency, locale, timezone, tax_regime, onboarding_completed_at)
  VALUES (v_user_id, 12500000, 'INR', 'en-IN', 'Asia/Kolkata', 'new', now());

  RETURN QUERY SELECT v_user_id, v_email, v_full_name, v_role, v_created_at;
END;
$function$;
