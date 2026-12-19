ALTER TABLE "recurring_series" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "idx_recurring_series_user" ON "recurring_series" USING btree ("user_id");--> statement-breakpoint
CREATE POLICY "recurring_series_select_own" ON "recurring_series" AS PERMISSIVE FOR SELECT TO "finpilot_app" USING ("recurring_series"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "recurring_series_insert_own" ON "recurring_series" AS PERMISSIVE FOR INSERT TO "finpilot_app" WITH CHECK ("recurring_series"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "recurring_series_update_own" ON "recurring_series" AS PERMISSIVE FOR UPDATE TO "finpilot_app" USING ("recurring_series"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
) WITH CHECK ("recurring_series"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "recurring_series_delete_own" ON "recurring_series" AS PERMISSIVE FOR DELETE TO "finpilot_app" USING ("recurring_series"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);