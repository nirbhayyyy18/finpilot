ALTER TABLE "goal_contributions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "goals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "idx_goal_contributions_goal" ON "goal_contributions" USING btree ("goal_id");--> statement-breakpoint
CREATE INDEX "idx_goal_contributions_source_txn" ON "goal_contributions" USING btree ("source_txn_id");--> statement-breakpoint
CREATE INDEX "idx_goals_user" ON "goals" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "goal_contributions" ADD CONSTRAINT "goal_contributions_amount_positive" CHECK ("goal_contributions"."amount_minor" > 0);--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_target_positive" CHECK ("goals"."target_minor" > 0);--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_saved_non_negative" CHECK ("goals"."saved_minor" >= 0);--> statement-breakpoint
CREATE POLICY "goal_contributions_select_own" ON "goal_contributions" AS PERMISSIVE FOR SELECT TO "finpilot_app" USING (
  EXISTS (
    SELECT 1
    FROM public.goals AS g
    WHERE g.id = "goal_contributions"."goal_id"
      AND g.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

  )
);--> statement-breakpoint
CREATE POLICY "goal_contributions_insert_own" ON "goal_contributions" AS PERMISSIVE FOR INSERT TO "finpilot_app" WITH CHECK (
        
  EXISTS (
    SELECT 1
    FROM public.goals AS g
    WHERE g.id = "goal_contributions"."goal_id"
      AND g.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

  )

        AND 
  (
    "goal_contributions"."source_txn_id" IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.transactions AS t
      WHERE t.id = "goal_contributions"."source_txn_id"
        AND t.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

    )
  )

      );--> statement-breakpoint
CREATE POLICY "goal_contributions_update_own" ON "goal_contributions" AS PERMISSIVE FOR UPDATE TO "finpilot_app" USING (
  EXISTS (
    SELECT 1
    FROM public.goals AS g
    WHERE g.id = "goal_contributions"."goal_id"
      AND g.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

  )
) WITH CHECK (
        
  EXISTS (
    SELECT 1
    FROM public.goals AS g
    WHERE g.id = "goal_contributions"."goal_id"
      AND g.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

  )

        AND 
  (
    "goal_contributions"."source_txn_id" IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.transactions AS t
      WHERE t.id = "goal_contributions"."source_txn_id"
        AND t.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

    )
  )

      );--> statement-breakpoint
CREATE POLICY "goal_contributions_delete_own" ON "goal_contributions" AS PERMISSIVE FOR DELETE TO "finpilot_app" USING (
  EXISTS (
    SELECT 1
    FROM public.goals AS g
    WHERE g.id = "goal_contributions"."goal_id"
      AND g.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

  )
);--> statement-breakpoint
CREATE POLICY "goals_select_own" ON "goals" AS PERMISSIVE FOR SELECT TO "finpilot_app" USING ("goals"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "goals_insert_own" ON "goals" AS PERMISSIVE FOR INSERT TO "finpilot_app" WITH CHECK (
        "goals"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

        AND 
  (
    "goals"."linked_account_id" IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.accounts AS a
      WHERE a.id = "goals"."linked_account_id"
        AND a.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

    )
  )

      );--> statement-breakpoint
CREATE POLICY "goals_update_own" ON "goals" AS PERMISSIVE FOR UPDATE TO "finpilot_app" USING ("goals"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
) WITH CHECK (
        "goals"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

        AND 
  (
    "goals"."linked_account_id" IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.accounts AS a
      WHERE a.id = "goals"."linked_account_id"
        AND a.user_id = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

    )
  )

      );--> statement-breakpoint
CREATE POLICY "goals_delete_own" ON "goals" AS PERMISSIVE FOR DELETE TO "finpilot_app" USING ("goals"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);