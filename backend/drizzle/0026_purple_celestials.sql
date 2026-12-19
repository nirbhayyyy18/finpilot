ALTER TABLE "tax_profiles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "tax_profiles_select_own" ON "tax_profiles" AS PERMISSIVE FOR SELECT TO "finpilot_app" USING ("tax_profiles"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "tax_profiles_insert_own" ON "tax_profiles" AS PERMISSIVE FOR INSERT TO "finpilot_app" WITH CHECK ("tax_profiles"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "tax_profiles_update_own" ON "tax_profiles" AS PERMISSIVE FOR UPDATE TO "finpilot_app" USING ("tax_profiles"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
) WITH CHECK ("tax_profiles"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "tax_profiles_delete_own" ON "tax_profiles" AS PERMISSIVE FOR DELETE TO "finpilot_app" USING ("tax_profiles"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);