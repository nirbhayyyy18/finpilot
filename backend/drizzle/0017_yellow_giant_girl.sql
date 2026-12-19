ALTER TABLE "ingestion_rows" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ingestions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "idx_ingestion_rows_ingestion" ON "ingestion_rows" USING btree ("ingestion_id");--> statement-breakpoint
CREATE INDEX "idx_ingestion_rows_category" ON "ingestion_rows" USING btree ("proposed_category_id");--> statement-breakpoint
CREATE INDEX "idx_ingestions_user" ON "ingestions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_ingestions_account" ON "ingestions" USING btree ("account_id");--> statement-breakpoint
ALTER TABLE "ingestion_rows" ADD CONSTRAINT "uq_ingestion_rows_ingestion_row" UNIQUE("ingestion_id","row_no");--> statement-breakpoint
ALTER TABLE "ingestion_rows" ADD CONSTRAINT "ingestion_rows_row_no_positive" CHECK ("ingestion_rows"."row_no" > 0);--> statement-breakpoint
ALTER TABLE "ingestion_rows" ADD CONSTRAINT "ingestion_rows_confidence_range" CHECK ("ingestion_rows"."confidence" IS NULL OR ("ingestion_rows"."confidence" >= 0 AND "ingestion_rows"."confidence" <= 1));--> statement-breakpoint
ALTER TABLE "ingestions" ADD CONSTRAINT "ingestions_progress_range" CHECK ("ingestions"."progress" BETWEEN 0 AND 100);--> statement-breakpoint
ALTER TABLE "ingestions" ADD CONSTRAINT "ingestions_total_rows_non_negative" CHECK ("ingestions"."total_rows" IS NULL OR "ingestions"."total_rows" >= 0);--> statement-breakpoint
CREATE POLICY "ingestion_rows_select_own" ON "ingestion_rows" AS PERMISSIVE FOR SELECT TO "finpilot_app" USING (
  EXISTS (
    SELECT 1
    FROM public.ingestions AS i
    WHERE i.id = "ingestion_rows"."ingestion_id"
      AND i.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

  )
);--> statement-breakpoint
CREATE POLICY "ingestion_rows_insert_own" ON "ingestion_rows" AS PERMISSIVE FOR INSERT TO "finpilot_app" WITH CHECK (
        
  EXISTS (
    SELECT 1
    FROM public.ingestions AS i
    WHERE i.id = "ingestion_rows"."ingestion_id"
      AND i.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

  )

        AND 
  (
    "ingestion_rows"."proposed_category_id" IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.categories AS c
      WHERE c.id = "ingestion_rows"."proposed_category_id"
        AND (
          c.user_id IS NULL
          OR c.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

        )
    )
  )

      );--> statement-breakpoint
CREATE POLICY "ingestion_rows_update_own" ON "ingestion_rows" AS PERMISSIVE FOR UPDATE TO "finpilot_app" USING (
  EXISTS (
    SELECT 1
    FROM public.ingestions AS i
    WHERE i.id = "ingestion_rows"."ingestion_id"
      AND i.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

  )
) WITH CHECK (
        
  EXISTS (
    SELECT 1
    FROM public.ingestions AS i
    WHERE i.id = "ingestion_rows"."ingestion_id"
      AND i.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

  )

        AND 
  (
    "ingestion_rows"."proposed_category_id" IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.categories AS c
      WHERE c.id = "ingestion_rows"."proposed_category_id"
        AND (
          c.user_id IS NULL
          OR c.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

        )
    )
  )

      );--> statement-breakpoint
CREATE POLICY "ingestion_rows_delete_own" ON "ingestion_rows" AS PERMISSIVE FOR DELETE TO "finpilot_app" USING (
  EXISTS (
    SELECT 1
    FROM public.ingestions AS i
    WHERE i.id = "ingestion_rows"."ingestion_id"
      AND i.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

  )
);--> statement-breakpoint
CREATE POLICY "ingestions_select_own" ON "ingestions" AS PERMISSIVE FOR SELECT TO "finpilot_app" USING ("ingestions"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "ingestions_insert_own" ON "ingestions" AS PERMISSIVE FOR INSERT TO "finpilot_app" WITH CHECK (
        "ingestions"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

        AND 
  (
    "ingestions"."account_id" IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.accounts AS a
      WHERE a.id = "ingestions"."account_id"
        AND a.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

    )
  )

      );--> statement-breakpoint
CREATE POLICY "ingestions_update_own" ON "ingestions" AS PERMISSIVE FOR UPDATE TO "finpilot_app" USING ("ingestions"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
) WITH CHECK (
        "ingestions"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

        AND 
  (
    "ingestions"."account_id" IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.accounts AS a
      WHERE a.id = "ingestions"."account_id"
        AND a.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

    )
  )

      );--> statement-breakpoint
CREATE POLICY "ingestions_delete_own" ON "ingestions" AS PERMISSIVE FOR DELETE TO "finpilot_app" USING ("ingestions"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);