ALTER TABLE "insights" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "idx_insights_user" ON "insights" USING btree ("user_id");--> statement-breakpoint
CREATE POLICY "insights_select_own" ON "insights" AS PERMISSIVE FOR SELECT TO "finpilot_app" USING ("insights"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "insights_insert_own" ON "insights" AS PERMISSIVE FOR INSERT TO "finpilot_app" WITH CHECK ("insights"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "insights_update_own" ON "insights" AS PERMISSIVE FOR UPDATE TO "finpilot_app" USING ("insights"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
) WITH CHECK ("insights"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "insights_delete_own" ON "insights" AS PERMISSIVE FOR DELETE TO "finpilot_app" USING ("insights"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.insights
TO finpilot_app;