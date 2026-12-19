ALTER TABLE "merchant_rules" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "idx_merchant_rules_user" ON "merchant_rules" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_merchant_rules_category" ON "merchant_rules" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "idx_merchant_rules_source_txn" ON "merchant_rules" USING btree ("created_from_txn_id");--> statement-breakpoint
CREATE POLICY "merchant_rules_select_own" ON "merchant_rules" AS PERMISSIVE FOR SELECT TO "finpilot_app" USING ("merchant_rules"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "merchant_rules_insert_own" ON "merchant_rules" AS PERMISSIVE FOR INSERT TO "finpilot_app" WITH CHECK (
        "merchant_rules"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

        AND 
  EXISTS (
    SELECT 1
    FROM public.categories AS c
    WHERE c.id = "merchant_rules"."category_id"
      AND (
        c.user_id IS NULL
        OR c.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

      )
  )

        AND 
  (
    "merchant_rules"."created_from_txn_id" IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.transactions AS t
      WHERE t.id = "merchant_rules"."created_from_txn_id"
        AND t.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

    )
  )

      );--> statement-breakpoint
CREATE POLICY "merchant_rules_update_own" ON "merchant_rules" AS PERMISSIVE FOR UPDATE TO "finpilot_app" USING ("merchant_rules"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
) WITH CHECK (
        "merchant_rules"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

        AND 
  EXISTS (
    SELECT 1
    FROM public.categories AS c
    WHERE c.id = "merchant_rules"."category_id"
      AND (
        c.user_id IS NULL
        OR c.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

      )
  )

        AND 
  (
    "merchant_rules"."created_from_txn_id" IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.transactions AS t
      WHERE t.id = "merchant_rules"."created_from_txn_id"
        AND t.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

    )
  )

      );--> statement-breakpoint
CREATE POLICY "merchant_rules_delete_own" ON "merchant_rules" AS PERMISSIVE FOR DELETE TO "finpilot_app" USING ("merchant_rules"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);