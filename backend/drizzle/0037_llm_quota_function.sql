-- Least-privilege helper to check a user's daily LLM quota without granting table SELECT on users or llm_calls.
CREATE OR REPLACE FUNCTION public.get_user_daily_llm_status(p_user_id uuid)
RETURNS TABLE (is_demo boolean, calls_today integer)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $$
  SELECT
    COALESCE((SELECT u.is_demo FROM public.users u WHERE u.id = p_user_id AND u.deleted_at IS NULL LIMIT 1), false) AS is_demo,
    (
      SELECT COUNT(*)::integer
      FROM public.llm_calls lc
      WHERE lc.user_id = p_user_id
        AND lc.created_at >= date_trunc('day', now() AT TIME ZONE 'UTC')
    ) AS calls_today;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.get_user_daily_llm_status(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_user_daily_llm_status(uuid) TO finpilot_app;
