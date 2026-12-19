ALTER TABLE "transaction_splits" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "transactions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "transaction_splits_select_own" ON "transaction_splits" AS PERMISSIVE FOR SELECT TO "finpilot_app" USING (
        EXISTS (
          SELECT 1
          FROM public.transactions AS t
          WHERE t.id = "transaction_splits"."transaction_id"
            AND t.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

        )
      );--> statement-breakpoint
CREATE POLICY "transaction_splits_insert_own" ON "transaction_splits" AS PERMISSIVE FOR INSERT TO "finpilot_app" WITH CHECK (
        EXISTS (
          SELECT 1
          FROM public.transactions AS t
          WHERE t.id = "transaction_splits"."transaction_id"
            AND t.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

        )
        AND EXISTS (
          SELECT 1
          FROM public.categories AS c
          WHERE c.id = "transaction_splits"."category_id"
            AND (
              c.user_id IS NULL
              OR c.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

            )
        )
      );--> statement-breakpoint
CREATE POLICY "transaction_splits_update_own" ON "transaction_splits" AS PERMISSIVE FOR UPDATE TO "finpilot_app" USING (
        EXISTS (
          SELECT 1
          FROM public.transactions AS t
          WHERE t.id = "transaction_splits"."transaction_id"
            AND t.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

        )
      ) WITH CHECK (
        EXISTS (
          SELECT 1
          FROM public.transactions AS t
          WHERE t.id = "transaction_splits"."transaction_id"
            AND t.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

        )
        AND EXISTS (
          SELECT 1
          FROM public.categories AS c
          WHERE c.id = "transaction_splits"."category_id"
            AND (
              c.user_id IS NULL
              OR c.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

            )
        )
      );--> statement-breakpoint
CREATE POLICY "transaction_splits_delete_own" ON "transaction_splits" AS PERMISSIVE FOR DELETE TO "finpilot_app" USING (
        EXISTS (
          SELECT 1
          FROM public.transactions AS t
          WHERE t.id = "transaction_splits"."transaction_id"
            AND t.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

        )
      );--> statement-breakpoint
CREATE POLICY "transactions_select_own" ON "transactions" AS PERMISSIVE FOR SELECT TO "finpilot_app" USING ("transactions"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "transactions_insert_own" ON "transactions" AS PERMISSIVE FOR INSERT TO "finpilot_app" WITH CHECK (
        "transactions"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

        AND 
  EXISTS (
    SELECT 1
    FROM public.accounts AS a
    WHERE a.id = "transactions"."account_id"
      AND a.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

  )

        AND 
  (
    "transactions"."category_id" IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.categories AS c
      WHERE c.id = "transactions"."category_id"
        AND (
          c.user_id IS NULL
          OR c.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

        )
    )
  )

      );--> statement-breakpoint
CREATE POLICY "transactions_update_own" ON "transactions" AS PERMISSIVE FOR UPDATE TO "finpilot_app" USING ("transactions"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
) WITH CHECK (
        "transactions"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

        AND 
  EXISTS (
    SELECT 1
    FROM public.accounts AS a
    WHERE a.id = "transactions"."account_id"
      AND a.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

  )

        AND 
  (
    "transactions"."category_id" IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.categories AS c
      WHERE c.id = "transactions"."category_id"
        AND (
          c.user_id IS NULL
          OR c.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

        )
    )
  )

      );--> statement-breakpoint
CREATE POLICY "transactions_delete_own" ON "transactions" AS PERMISSIVE FOR DELETE TO "finpilot_app" USING ("transactions"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);