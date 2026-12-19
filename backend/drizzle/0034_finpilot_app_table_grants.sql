-- Explicit least-privilege table grants for the runtime application role.
-- RLS policies remain the row-level authorization boundary.
GRANT USAGE ON SCHEMA public TO finpilot_app;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.accounts,
  public.categories,
  public.transactions,
  public.transaction_splits,
  public.budgets,
  public.user_profiles,
  public.refresh_tokens,
  public.merchant_rules,
  public.recurring_series,
  public.goals,
  public.goal_contributions,
  public.loans,
  public.ingestions,
  public.ingestion_rows,
  public.insights,
  public.forecasts,
  public.anomalies,
  public.notifications,
  public.chat_sessions,
  public.chat_messages,
  public.tax_profiles,
  public.tags,
  public.transaction_tags,
  public.groups,
  public.group_members,
  public.group_expenses,
  public.expense_shares,
  public.merchants,
  public.knowledge_chunks
TO finpilot_app;
--> statement-breakpoint
GRANT INSERT ON TABLE public.audit_logs, public.llm_calls TO finpilot_app;
