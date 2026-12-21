-- Password reset tokens table & SECURITY DEFINER auth functions

CREATE TABLE IF NOT EXISTS "public"."password_reset_tokens" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "user_id" uuid NOT NULL REFERENCES "public"."users"("id") ON DELETE CASCADE,
  "token_hash" text NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "used_at" timestamptz,
  "created_at" timestamptz DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_password_reset_tokens_user"
  ON "public"."password_reset_tokens" ("user_id");

CREATE INDEX IF NOT EXISTS "idx_password_reset_tokens_expires"
  ON "public"."password_reset_tokens" ("expires_at");

CREATE UNIQUE INDEX IF NOT EXISTS "uq_password_reset_tokens_hash"
  ON "public"."password_reset_tokens" ("token_hash");

ALTER TABLE "public"."password_reset_tokens" ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "password_reset_tokens_select_own" ON "public"."password_reset_tokens";
DROP POLICY IF EXISTS "password_reset_tokens_insert_own" ON "public"."password_reset_tokens";
DROP POLICY IF EXISTS "password_reset_tokens_update_own" ON "public"."password_reset_tokens";
DROP POLICY IF EXISTS "password_reset_tokens_delete_own" ON "public"."password_reset_tokens";

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'finpilot_app') THEN
    CREATE POLICY "password_reset_tokens_select_own" ON "public"."password_reset_tokens"
      FOR SELECT TO "finpilot_app"
      USING ("user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid);

    CREATE POLICY "password_reset_tokens_insert_own" ON "public"."password_reset_tokens"
      FOR INSERT TO "finpilot_app"
      WITH CHECK ("user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid);

    CREATE POLICY "password_reset_tokens_update_own" ON "public"."password_reset_tokens"
      FOR UPDATE TO "finpilot_app"
      USING ("user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
      WITH CHECK ("user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid);

    CREATE POLICY "password_reset_tokens_delete_own" ON "public"."password_reset_tokens"
      FOR DELETE TO "finpilot_app"
      USING ("user_id" = NULLIF(current_setting('app.current_user_id', true), '')::uuid);
  END IF;
END $$;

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
  SELECT *
  INTO v_user
  FROM "public"."users"
  WHERE "email" = btrim(p_email)::citext
    AND "deleted_at" IS NULL
    AND "is_demo" = false
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Invalidate prior unused reset tokens for this user
  UPDATE "public"."password_reset_tokens"
  SET "used_at" = now()
  WHERE "user_id" = v_user."id"
    AND "used_at" IS NULL;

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
  SELECT *
  INTO v_reset
  FROM "public"."password_reset_tokens"
  WHERE "token_hash" = p_token_hash
    AND "used_at" IS NULL
    AND "expires_at" > now()
  LIMIT 1
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  UPDATE "public"."password_reset_tokens"
  SET "used_at" = now()
  WHERE "user_id" = v_reset."user_id"
    AND "used_at" IS NULL;

  UPDATE "public"."users"
  SET "password_hash" = p_password_hash,
      "updated_at" = now()
  WHERE "id" = v_reset."user_id"
    AND "deleted_at" IS NULL
  RETURNING "users"."email"::text INTO v_email;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Revoke active refresh sessions after password reset
  UPDATE "public"."refresh_tokens"
  SET "revoked_at" = now()
  WHERE "user_id" = v_reset."user_id"
    AND "revoked_at" IS NULL;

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
