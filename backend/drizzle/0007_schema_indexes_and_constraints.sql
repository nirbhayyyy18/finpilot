DROP INDEX "uq_budgets_user_category_month";--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_merchant_id_merchants_id_fk" FOREIGN KEY ("merchant_id") REFERENCES "public"."merchants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_budgets_user_overall_month" ON "budgets" USING btree ("user_id","month") WHERE "budgets"."category_id" IS NULL;--> statement-breakpoint
CREATE INDEX "idx_anom_user_status" ON "anomalies" USING btree ("user_id","status");--> statement-breakpoint
CREATE INDEX "idx_chunks_vec" ON "knowledge_chunks" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "idx_notif_unread" ON "notifications" USING btree ("user_id") WHERE "notifications"."read_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_budgets_user_category_month" ON "budgets" USING btree ("user_id","category_id","month") WHERE "budgets"."category_id" IS NOT NULL;