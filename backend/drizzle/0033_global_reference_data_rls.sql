-- The merchant directory and RAG knowledge base are shared reference data.
-- Reads are available to authenticated application users; writes are admin-only.
CREATE OR REPLACE FUNCTION public.is_finpilot_admin(p_user_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.id = p_user_id
      AND u.role IN ('admin', 'super_admin', 'system_admin')
      AND u.deleted_at IS NULL
  );
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.is_finpilot_admin(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_finpilot_admin(uuid) TO finpilot_app;
--> statement-breakpoint
ALTER TABLE public.merchants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_chunks ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.merchants TO finpilot_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.knowledge_chunks TO finpilot_app;
--> statement-breakpoint
DROP POLICY IF EXISTS merchants_select_all ON public.merchants;
DROP POLICY IF EXISTS merchants_insert_admin ON public.merchants;
DROP POLICY IF EXISTS merchants_update_admin ON public.merchants;
DROP POLICY IF EXISTS merchants_delete_admin ON public.merchants;
CREATE POLICY merchants_select_all ON public.merchants FOR SELECT TO finpilot_app USING (true);
CREATE POLICY merchants_insert_admin ON public.merchants FOR INSERT TO finpilot_app
WITH CHECK (public.is_finpilot_admin(NULLIF(current_setting('app.current_user_id', true), '')::uuid));
CREATE POLICY merchants_update_admin ON public.merchants FOR UPDATE TO finpilot_app
USING (public.is_finpilot_admin(NULLIF(current_setting('app.current_user_id', true), '')::uuid))
WITH CHECK (public.is_finpilot_admin(NULLIF(current_setting('app.current_user_id', true), '')::uuid));
CREATE POLICY merchants_delete_admin ON public.merchants FOR DELETE TO finpilot_app
USING (public.is_finpilot_admin(NULLIF(current_setting('app.current_user_id', true), '')::uuid));
--> statement-breakpoint
DROP POLICY IF EXISTS knowledge_chunks_select_all ON public.knowledge_chunks;
DROP POLICY IF EXISTS knowledge_chunks_insert_admin ON public.knowledge_chunks;
DROP POLICY IF EXISTS knowledge_chunks_update_admin ON public.knowledge_chunks;
DROP POLICY IF EXISTS knowledge_chunks_delete_admin ON public.knowledge_chunks;
CREATE POLICY knowledge_chunks_select_all ON public.knowledge_chunks FOR SELECT TO finpilot_app USING (true);
CREATE POLICY knowledge_chunks_insert_admin ON public.knowledge_chunks FOR INSERT TO finpilot_app
WITH CHECK (public.is_finpilot_admin(NULLIF(current_setting('app.current_user_id', true), '')::uuid));
CREATE POLICY knowledge_chunks_update_admin ON public.knowledge_chunks FOR UPDATE TO finpilot_app
USING (public.is_finpilot_admin(NULLIF(current_setting('app.current_user_id', true), '')::uuid))
WITH CHECK (public.is_finpilot_admin(NULLIF(current_setting('app.current_user_id', true), '')::uuid));
CREATE POLICY knowledge_chunks_delete_admin ON public.knowledge_chunks FOR DELETE TO finpilot_app
USING (public.is_finpilot_admin(NULLIF(current_setting('app.current_user_id', true), '')::uuid));
