ALTER TABLE "llm_calls" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "llm_calls_insert_own" ON "llm_calls" AS PERMISSIVE FOR INSERT TO "finpilot_app" WITH CHECK ("llm_calls"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "audit_logs_insert_own" ON "audit_logs" AS PERMISSIVE FOR INSERT TO "finpilot_app" WITH CHECK ("audit_logs"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);