-- Re-apply the runtime privileges needed by semantic retrieval.
-- This is intentionally idempotent and does not change existing row-level policies.
GRANT USAGE ON SCHEMA public TO finpilot_app;
--> statement-breakpoint
GRANT SELECT ON TABLE public.knowledge_chunks TO finpilot_app;
--> statement-breakpoint
GRANT USAGE ON TYPE public.vector TO finpilot_app;
