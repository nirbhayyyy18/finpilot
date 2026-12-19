ALTER TABLE "refresh_tokens" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "idx_refresh_tokens_user" ON "refresh_tokens" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_refresh_tokens_family" ON "refresh_tokens" USING btree ("family_id");--> statement-breakpoint
CREATE INDEX "idx_refresh_tokens_expires" ON "refresh_tokens" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_refresh_tokens_token_hash" ON "refresh_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE POLICY "refresh_tokens_select_own" ON "refresh_tokens" AS PERMISSIVE FOR SELECT TO "finpilot_app" USING ("refresh_tokens"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "refresh_tokens_insert_own" ON "refresh_tokens" AS PERMISSIVE FOR INSERT TO "finpilot_app" WITH CHECK ("refresh_tokens"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "refresh_tokens_update_own" ON "refresh_tokens" AS PERMISSIVE FOR UPDATE TO "finpilot_app" USING ("refresh_tokens"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
) WITH CHECK ("refresh_tokens"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "refresh_tokens_delete_own" ON "refresh_tokens" AS PERMISSIVE FOR DELETE TO "finpilot_app" USING ("refresh_tokens"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE
ON TABLE public.refresh_tokens
TO finpilot_app;