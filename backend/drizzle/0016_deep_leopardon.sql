ALTER TABLE "loans" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "idx_loans_user" ON "loans" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "loans" ADD CONSTRAINT "loans_principal_positive" CHECK ("loans"."principal_minor" > 0);--> statement-breakpoint
ALTER TABLE "loans" ADD CONSTRAINT "loans_rate_non_negative" CHECK ("loans"."rate_bps" >= 0);--> statement-breakpoint
ALTER TABLE "loans" ADD CONSTRAINT "loans_tenure_positive" CHECK ("loans"."tenure_months" > 0);--> statement-breakpoint
ALTER TABLE "loans" ADD CONSTRAINT "loans_emi_positive" CHECK ("loans"."emi_minor" > 0);--> statement-breakpoint
CREATE POLICY "loans_select_own" ON "loans" AS PERMISSIVE FOR SELECT TO "finpilot_app" USING ("loans"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "loans_insert_own" ON "loans" AS PERMISSIVE FOR INSERT TO "finpilot_app" WITH CHECK ("loans"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "loans_update_own" ON "loans" AS PERMISSIVE FOR UPDATE TO "finpilot_app" USING ("loans"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
) WITH CHECK ("loans"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "loans_delete_own" ON "loans" AS PERMISSIVE FOR DELETE TO "finpilot_app" USING ("loans"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);