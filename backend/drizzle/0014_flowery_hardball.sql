ALTER TABLE "budgets" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "idx_budgets_user" ON "budgets" USING btree ("user_id");--> statement-breakpoint
CREATE POLICY "budgets_select_own" ON "budgets" AS PERMISSIVE FOR SELECT TO "finpilot_app" USING ("budgets"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "budgets_insert_own" ON "budgets" AS PERMISSIVE FOR INSERT TO "finpilot_app" WITH CHECK (
        "budgets"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

        AND 
  (
    "budgets"."category_id" IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.categories AS c
      WHERE c.id = "budgets"."category_id"
        AND (
          c.user_id IS NULL
          OR c.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

        )
    )
  )

      );--> statement-breakpoint
CREATE POLICY "budgets_update_own" ON "budgets" AS PERMISSIVE FOR UPDATE TO "finpilot_app" USING ("budgets"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
) WITH CHECK (
        "budgets"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

        AND 
  (
    "budgets"."category_id" IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.categories AS c
      WHERE c.id = "budgets"."category_id"
        AND (
          c.user_id IS NULL
          OR c.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

        )
    )
  )

      );--> statement-breakpoint
CREATE POLICY "budgets_delete_own" ON "budgets" AS PERMISSIVE FOR DELETE TO "finpilot_app" USING ("budgets"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);