ALTER TABLE "tags" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "transaction_tags" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "idx_transaction_tags_tag" ON "transaction_tags" USING btree ("tag_id");--> statement-breakpoint
CREATE POLICY "tags_select_own" ON "tags" AS PERMISSIVE FOR SELECT TO "finpilot_app" USING ("tags"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "tags_insert_own" ON "tags" AS PERMISSIVE FOR INSERT TO "finpilot_app" WITH CHECK ("tags"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "tags_update_own" ON "tags" AS PERMISSIVE FOR UPDATE TO "finpilot_app" USING ("tags"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
) WITH CHECK ("tags"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "tags_delete_own" ON "tags" AS PERMISSIVE FOR DELETE TO "finpilot_app" USING ("tags"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "transaction_tags_select_own" ON "transaction_tags" AS PERMISSIVE FOR SELECT TO "finpilot_app" USING (
  EXISTS (
    SELECT 1
    FROM public.transactions AS t
    WHERE t.id = "transaction_tags"."transaction_id"
      AND t.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

  )
  AND EXISTS (
    SELECT 1
    FROM public.tags AS tg
    WHERE tg.id = "transaction_tags"."tag_id"
      AND tg.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

  )
);--> statement-breakpoint
CREATE POLICY "transaction_tags_insert_own" ON "transaction_tags" AS PERMISSIVE FOR INSERT TO "finpilot_app" WITH CHECK (
  EXISTS (
    SELECT 1
    FROM public.transactions AS t
    WHERE t.id = "transaction_tags"."transaction_id"
      AND t.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

  )
  AND EXISTS (
    SELECT 1
    FROM public.tags AS tg
    WHERE tg.id = "transaction_tags"."tag_id"
      AND tg.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

  )
);--> statement-breakpoint
CREATE POLICY "transaction_tags_update_own" ON "transaction_tags" AS PERMISSIVE FOR UPDATE TO "finpilot_app" USING (
  EXISTS (
    SELECT 1
    FROM public.transactions AS t
    WHERE t.id = "transaction_tags"."transaction_id"
      AND t.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

  )
  AND EXISTS (
    SELECT 1
    FROM public.tags AS tg
    WHERE tg.id = "transaction_tags"."tag_id"
      AND tg.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

  )
) WITH CHECK (
  EXISTS (
    SELECT 1
    FROM public.transactions AS t
    WHERE t.id = "transaction_tags"."transaction_id"
      AND t.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

  )
  AND EXISTS (
    SELECT 1
    FROM public.tags AS tg
    WHERE tg.id = "transaction_tags"."tag_id"
      AND tg.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

  )
);--> statement-breakpoint
CREATE POLICY "transaction_tags_delete_own" ON "transaction_tags" AS PERMISSIVE FOR DELETE TO "finpilot_app" USING (
  EXISTS (
    SELECT 1
    FROM public.transactions AS t
    WHERE t.id = "transaction_tags"."transaction_id"
      AND t.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

  )
  AND EXISTS (
    SELECT 1
    FROM public.tags AS tg
    WHERE tg.id = "transaction_tags"."tag_id"
      AND tg.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

  )
);--> statement-breakpoint
ALTER POLICY "refresh_tokens_select_own" ON "refresh_tokens" TO finpilot_app USING ("refresh_tokens"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.tags TO finpilot_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.transaction_tags TO finpilot_app;