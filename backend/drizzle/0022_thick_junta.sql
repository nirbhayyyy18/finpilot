ALTER TABLE "forecasts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "idx_forecasts_user" ON "forecasts" USING btree ("user_id");--> statement-breakpoint
CREATE POLICY "forecasts_select_own" ON "forecasts" AS PERMISSIVE FOR SELECT TO "finpilot_app" USING ("forecasts"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "forecasts_insert_own" ON "forecasts" AS PERMISSIVE FOR INSERT TO "finpilot_app" WITH CHECK (
        "forecasts"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

        AND (
  category_id IS NULL
  OR EXISTS (
    SELECT 1
    FROM public.categories AS c
    WHERE c.id = category_id
      AND (c.user_id IS NULL OR c.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
)
  )
)
      );--> statement-breakpoint
CREATE POLICY "forecasts_update_own" ON "forecasts" AS PERMISSIVE FOR UPDATE TO "finpilot_app" USING ("forecasts"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
) WITH CHECK (
        "forecasts"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

        AND (
  category_id IS NULL
  OR EXISTS (
    SELECT 1
    FROM public.categories AS c
    WHERE c.id = category_id
      AND (c.user_id IS NULL OR c.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
)
  )
)
      );--> statement-breakpoint
CREATE POLICY "forecasts_delete_own" ON "forecasts" AS PERMISSIVE FOR DELETE TO "finpilot_app" USING ("forecasts"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.forecasts TO finpilot_app;
