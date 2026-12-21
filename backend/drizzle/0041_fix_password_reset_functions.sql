-- Fix ambiguous PL/pgSQL OUT variable vs column references in password reset functions

CREATE OR REPLACE FUNCTION "public"."auth_create_password_reset"(
  p_email text,
  p_token_hash text,
  p_expires_at timestamptz
)
RETURNS TABLE (
  user_id uuid,
  email text,
  full_name text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_user "public"."users"%ROWTYPE;
BEGIN
  SELECT u.*
  INTO v_user
  FROM "public"."users" AS u
  WHERE u."email" = btrim(p_email)::citext
    AND u."deleted_at" IS NULL
    AND u."is_demo" = false
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  UPDATE "public"."password_reset_tokens" AS prt
  SET "used_at" = now()
  WHERE prt."user_id" = v_user."id"
    AND prt."used_at" IS NULL;

  INSERT INTO "public"."password_reset_tokens" ("user_id", "token_hash", "expires_at")
  VALUES (v_user."id", p_token_hash, p_expires_at);

  RETURN QUERY
  SELECT v_user."id", v_user."email"::text, v_user."full_name";
END;
$$;

CREATE OR REPLACE FUNCTION "public"."auth_consume_password_reset"(
  p_token_hash text,
  p_password_hash text
)
RETURNS TABLE (
  user_id uuid,
  email text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_reset "public"."password_reset_tokens"%ROWTYPE;
  v_email text;
BEGIN
  SELECT prt.*
  INTO v_reset
  FROM "public"."password_reset_tokens" AS prt
  WHERE prt."token_hash" = p_token_hash
    AND prt."used_at" IS NULL
    AND prt."expires_at" > now()
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  UPDATE "public"."password_reset_tokens" AS prt
  SET "used_at" = now()
  WHERE prt."user_id" = v_reset."user_id"
    AND prt."used_at" IS NULL;

  UPDATE "public"."users" AS u
  SET "password_hash" = p_password_hash,
      "updated_at" = now()
  WHERE u."id" = v_reset."user_id"
    AND u."deleted_at" IS NULL
  RETURNING u."email"::text INTO v_email;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  UPDATE "public"."refresh_tokens" AS rt
  SET "revoked_at" = now()
  WHERE rt."user_id" = v_reset."user_id"
    AND rt."revoked_at" IS NULL;

  RETURN QUERY
  SELECT v_reset."user_id", v_email;
END;
$$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'finpilot_app') THEN
    REVOKE ALL ON FUNCTION "public"."auth_create_password_reset"(text, text, timestamptz) FROM PUBLIC;
    REVOKE ALL ON FUNCTION "public"."auth_consume_password_reset"(text, text) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION "public"."auth_create_password_reset"(text, text, timestamptz) TO "finpilot_app";
    GRANT EXECUTE ON FUNCTION "public"."auth_consume_password_reset"(text, text) TO "finpilot_app";
  END IF;
END $$;
