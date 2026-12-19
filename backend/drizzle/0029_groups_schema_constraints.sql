CREATE INDEX "idx_group_members_user_group" ON "group_members" USING btree ("user_id","group_id");--> statement-breakpoint
CREATE INDEX "idx_group_expenses_group_occurred" ON "group_expenses" USING btree ("group_id","occurred_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "idx_expense_shares_user_expense" ON "expense_shares" USING btree ("user_id","expense_id");--> statement-breakpoint
ALTER TABLE "group_members" ADD CONSTRAINT "group_members_role_valid" CHECK ("group_members"."role" IN ('admin', 'member'));--> statement-breakpoint
ALTER TABLE "group_expenses" ADD CONSTRAINT "group_expenses_amount_positive" CHECK ("group_expenses"."amount_minor" > 0);--> statement-breakpoint
ALTER TABLE "expense_shares" ADD CONSTRAINT "expense_shares_amount_positive" CHECK ("expense_shares"."share_minor" > 0);