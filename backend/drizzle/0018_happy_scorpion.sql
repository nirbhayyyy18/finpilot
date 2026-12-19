ALTER TABLE "chat_sessions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "chat_messages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "idx_chat_sessions_user" ON "chat_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_chat_messages_session_created" ON "chat_messages" USING btree ("session_id","created_at");--> statement-breakpoint
CREATE POLICY "chat_sessions_select_own" ON "chat_sessions" AS PERMISSIVE FOR SELECT TO "finpilot_app" USING ("chat_sessions"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "chat_sessions_insert_own" ON "chat_sessions" AS PERMISSIVE FOR INSERT TO "finpilot_app" WITH CHECK ("chat_sessions"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "chat_sessions_update_own" ON "chat_sessions" AS PERMISSIVE FOR UPDATE TO "finpilot_app" USING ("chat_sessions"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
) WITH CHECK ("chat_sessions"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "chat_sessions_delete_own" ON "chat_sessions" AS PERMISSIVE FOR DELETE TO "finpilot_app" USING ("chat_sessions"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "chat_messages_select_own_session" ON "chat_messages" AS PERMISSIVE FOR SELECT TO "finpilot_app" USING (
  EXISTS (
    SELECT 1
    FROM public.chat_sessions AS cs
    WHERE cs.id = "chat_messages"."session_id"
      AND cs.user_id =
        NULLIF(current_setting('app.current_user_id', true), '')::uuid
  )
);--> statement-breakpoint
CREATE POLICY "chat_messages_insert_own_session" ON "chat_messages" AS PERMISSIVE FOR INSERT TO "finpilot_app" WITH CHECK (
  EXISTS (
    SELECT 1
    FROM public.chat_sessions AS cs
    WHERE cs.id = "chat_messages"."session_id"
      AND cs.user_id =
        NULLIF(current_setting('app.current_user_id', true), '')::uuid
  )
);--> statement-breakpoint
CREATE POLICY "chat_messages_update_own_session" ON "chat_messages" AS PERMISSIVE FOR UPDATE TO "finpilot_app" USING (
  EXISTS (
    SELECT 1
    FROM public.chat_sessions AS cs
    WHERE cs.id = "chat_messages"."session_id"
      AND cs.user_id =
        NULLIF(current_setting('app.current_user_id', true), '')::uuid
  )
) WITH CHECK (
  EXISTS (
    SELECT 1
    FROM public.chat_sessions AS cs
    WHERE cs.id = "chat_messages"."session_id"
      AND cs.user_id =
        NULLIF(current_setting('app.current_user_id', true), '')::uuid
  )
);--> statement-breakpoint
CREATE POLICY "chat_messages_delete_own_session" ON "chat_messages" AS PERMISSIVE FOR DELETE TO "finpilot_app" USING (
  EXISTS (
    SELECT 1
    FROM public.chat_sessions AS cs
    WHERE cs.id = "chat_messages"."session_id"
      AND cs.user_id =
        NULLIF(current_setting('app.current_user_id', true), '')::uuid
  )
);
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.chat_sessions TO finpilot_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.chat_messages TO finpilot_app;
