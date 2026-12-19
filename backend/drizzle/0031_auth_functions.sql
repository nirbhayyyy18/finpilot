
-- ============================================================
-- FinPilot M1: Authentication database functions
-- Migration: 0031_auth_functions.sql
-- ============================================================

-- 1. Dedicated authentication helper role
CREATE ROLE finpilot_auth_helper
    NOLOGIN
    NOSUPERUSER
    NOCREATEDB
    NOCREATEROLE
    NOINHERIT
    NOREPLICATION
    NOBYPASSRLS;

--> statement-breakpoint

-- 2. Minimum schema and table permissions
GRANT USAGE ON SCHEMA public TO finpilot_auth_helper;

GRANT SELECT, INSERT
ON TABLE public.users
TO finpilot_auth_helper;

GRANT INSERT
ON TABLE public.user_profiles
TO finpilot_auth_helper;

--> statement-breakpoint

-- 3. Restrict users-table SELECT to authentication helper
CREATE POLICY users_auth_helper_select
ON public.users
FOR SELECT
TO finpilot_auth_helper
USING (true);

--> statement-breakpoint

-- 4. Restrict users-table INSERT to authentication helper
CREATE POLICY users_auth_helper_insert
ON public.users
FOR INSERT
TO finpilot_auth_helper
WITH CHECK (
    role = 'user'
    AND is_demo = false
);

--> statement-breakpoint

-- 5. Allow helper to create only the matching user profile
CREATE POLICY user_profiles_auth_helper_insert
ON public.user_profiles
FOR INSERT
TO finpilot_auth_helper
WITH CHECK (
    user_id = NULLIF(
        pg_catalog.current_setting(
            'app.current_user_id',
            true
        ),
        ''
    )::uuid
);

--> statement-breakpoint

-- 6. Registration function
CREATE OR REPLACE FUNCTION public.auth_register_user(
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
SET search_path TO 'pg_catalog'
AS $function$
DECLARE
    v_email text;
    v_user_id uuid;
    v_email_result text;
    v_full_name text;
    v_role text;
    v_created_at timestamptz;
BEGIN
    v_email := pg_catalog.btrim(p_email);

    IF v_email IS NULL OR v_email = '' THEN
        RAISE EXCEPTION 'Email is required'
            USING ERRCODE = '22023';
    END IF;

    IF p_password_hash IS NULL OR p_password_hash = '' THEN
        RAISE EXCEPTION 'Password hash is required'
            USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.users AS u (
        email,
        password_hash,
        full_name,
        role,
        is_demo
    )
    VALUES (
        v_email::public.citext,
        p_password_hash,
        NULLIF(pg_catalog.btrim(p_full_name), ''),
        'user',
        false
    )
    RETURNING
        u.id,
        u.email::text,
        u.full_name,
        u.role,
        u.created_at
    INTO
        v_user_id,
        v_email_result,
        v_full_name,
        v_role,
        v_created_at;

    -- Set transaction-local identity for profile RLS.
    PERFORM pg_catalog.set_config(
        'app.current_user_id',
        v_user_id::text,
        true
    );

    INSERT INTO public.user_profiles (
        user_id
    )
    VALUES (
        v_user_id
    );

    RETURN QUERY
    SELECT
        v_user_id,
        v_email_result,
        v_full_name,
        v_role,
        v_created_at;
END;
$function$;

--> statement-breakpoint

-- 7. Login credential lookup function
CREATE OR REPLACE FUNCTION public.auth_get_user_by_email(
    p_email text
)
RETURNS TABLE (
    user_id uuid,
    email text,
    password_hash text,
    full_name text,
    role text,
    is_demo boolean,
    email_verified_at timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog'
AS $function$
    SELECT
        u.id,
        u.email::text,
        u.password_hash,
        u.full_name,
        u.role,
        u.is_demo,
        u.email_verified_at
    FROM public.users AS u
    WHERE u.email = pg_catalog.btrim(p_email)::public.citext
      AND u.deleted_at IS NULL
    LIMIT 1;
$function$;

GRANT CREATE ON SCHEMA public
TO finpilot_auth_helper;

--> statement-breakpoint

-- 8. Transfer function ownership to restricted role
ALTER FUNCTION public.auth_register_user(text, text, text)
OWNER TO finpilot_auth_helper;

ALTER FUNCTION public.auth_get_user_by_email(text)
OWNER TO finpilot_auth_helper;

--> statement-breakpoint

-- 9. Remove default PUBLIC execution permissions
REVOKE ALL
ON FUNCTION public.auth_register_user(text, text, text)
FROM PUBLIC;

REVOKE ALL
ON FUNCTION public.auth_get_user_by_email(text)
FROM PUBLIC;

--> statement-breakpoint

-- 10. Allow only the application role to execute these functions
GRANT EXECUTE
ON FUNCTION public.auth_register_user(text, text, text)
TO finpilot_app;

GRANT EXECUTE
ON FUNCTION public.auth_get_user_by_email(text)
TO finpilot_app;

REVOKE CREATE ON SCHEMA public
FROM finpilot_auth_helper;
