ALTER TABLE "anomalies" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP INDEX "idx_anom_user_status";--> statement-breakpoint
CREATE INDEX "idx_anom_user_status" ON "anomalies" USING btree ("user_id","status","created_at" DESC NULLS LAST);--> statement-breakpoint
ALTER TABLE "anomalies" ADD CONSTRAINT "anomalies_score_range" CHECK ("anomalies"."score" IS NULL OR ("anomalies"."score" >= 0 AND "anomalies"."score" <= 1));--> statement-breakpoint
CREATE POLICY "anomalies_select_own" ON "anomalies" AS PERMISSIVE FOR SELECT TO "finpilot_app" USING ("anomalies"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "anomalies_insert_own" ON "anomalies" AS PERMISSIVE FOR INSERT TO "finpilot_app" WITH CHECK (
        "anomalies"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

        AND 
  (
    "anomalies"."transaction_id" IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.transactions AS t
      WHERE t.id = "anomalies"."transaction_id"
        AND t.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

    )
  )

      );--> statement-breakpoint
CREATE POLICY "anomalies_update_own" ON "anomalies" AS PERMISSIVE FOR UPDATE TO "finpilot_app" USING ("anomalies"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
) WITH CHECK (
        "anomalies"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

        AND 
  (
    "anomalies"."transaction_id" IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.transactions AS t
      WHERE t.id = "anomalies"."transaction_id"
        AND t.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

    )
  )

      );--> statement-breakpoint
CREATE POLICY "anomalies_delete_own" ON "anomalies" AS PERMISSIVE FOR DELETE TO "finpilot_app" USING ("anomalies"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.anomalies TO finpilot_app;
