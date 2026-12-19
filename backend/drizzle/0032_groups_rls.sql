-- Group collaboration RLS.
-- Helper predicates are SECURITY DEFINER to avoid recursive RLS evaluation.
CREATE OR REPLACE FUNCTION public.is_group_member(p_group_id uuid, p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.group_members gm
    WHERE gm.group_id = p_group_id AND gm.user_id = p_user_id
  );
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.is_group_admin(p_group_id uuid, p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.group_members gm
    WHERE gm.group_id = p_group_id AND gm.user_id = p_user_id AND gm.role = 'admin'
  );
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.is_group_creator(p_group_id uuid, p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.groups g
    WHERE g.id = p_group_id AND g.created_by = p_user_id
  );
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.is_group_expense_manager(p_expense_id uuid, p_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.group_expenses ge
    WHERE ge.id = p_expense_id
      AND (ge.paid_by = p_user_id OR public.is_group_admin(ge.group_id, p_user_id))
  );
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.is_group_expense_recipient_member(p_expense_id uuid, p_recipient_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.group_expenses ge
    JOIN public.group_members gm ON gm.group_id = ge.group_id
    WHERE ge.id = p_expense_id AND gm.user_id = p_recipient_id
  );
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.is_group_member(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_group_admin(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_group_creator(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_group_expense_manager(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_group_expense_recipient_member(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_group_member(uuid, uuid) TO finpilot_app;
GRANT EXECUTE ON FUNCTION public.is_group_admin(uuid, uuid) TO finpilot_app;
GRANT EXECUTE ON FUNCTION public.is_group_creator(uuid, uuid) TO finpilot_app;
GRANT EXECUTE ON FUNCTION public.is_group_expense_manager(uuid, uuid) TO finpilot_app;
GRANT EXECUTE ON FUNCTION public.is_group_expense_recipient_member(uuid, uuid) TO finpilot_app;
--> statement-breakpoint
-- The group creator is automatically made an admin. Recreating this trigger
-- makes the migration safe on databases where the trigger was provisioned manually.
CREATE OR REPLACE FUNCTION public.add_group_creator_as_admin()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $$
BEGIN
  INSERT INTO public.group_members (group_id, user_id, role)
  VALUES (NEW.id, NEW.created_by, 'admin')
  ON CONFLICT (group_id, user_id) DO NOTHING;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS groups_creator_auto_membership ON public.groups;
CREATE TRIGGER groups_creator_auto_membership
AFTER INSERT ON public.groups
FOR EACH ROW EXECUTE FUNCTION public.add_group_creator_as_admin();
--> statement-breakpoint
ALTER TABLE public.groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.group_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expense_shares ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.groups TO finpilot_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.group_members TO finpilot_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.group_expenses TO finpilot_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.expense_shares TO finpilot_app;
--> statement-breakpoint
-- Remove both current and superseded policy names before installing one
-- canonical policy per operation. This prevents permissive-policy OR widening.
DROP POLICY IF EXISTS groups_select_member ON public.groups;
DROP POLICY IF EXISTS groups_insert_creator ON public.groups;
DROP POLICY IF EXISTS groups_update_creator ON public.groups;
DROP POLICY IF EXISTS groups_delete_creator ON public.groups;
DROP POLICY IF EXISTS groups_update_admin ON public.groups;
DROP POLICY IF EXISTS groups_delete_admin ON public.groups;
DROP POLICY IF EXISTS group_members_select_group ON public.group_members;
DROP POLICY IF EXISTS group_members_insert_creator ON public.group_members;
DROP POLICY IF EXISTS group_members_update_creator ON public.group_members;
DROP POLICY IF EXISTS group_members_delete_member_or_creator ON public.group_members;
DROP POLICY IF EXISTS group_members_insert_admin ON public.group_members;
DROP POLICY IF EXISTS group_members_update_admin ON public.group_members;
DROP POLICY IF EXISTS group_members_delete_admin ON public.group_members;
DROP POLICY IF EXISTS group_expenses_select_member ON public.group_expenses;
DROP POLICY IF EXISTS group_expenses_insert_member_payer ON public.group_expenses;
DROP POLICY IF EXISTS group_expenses_update_payer_or_creator ON public.group_expenses;
DROP POLICY IF EXISTS group_expenses_delete_payer_or_creator ON public.group_expenses;
DROP POLICY IF EXISTS group_expenses_insert_member ON public.group_expenses;
DROP POLICY IF EXISTS group_expenses_update_payer_admin ON public.group_expenses;
DROP POLICY IF EXISTS group_expenses_delete_admin ON public.group_expenses;
DROP POLICY IF EXISTS expense_shares_select_member ON public.expense_shares;
DROP POLICY IF EXISTS expense_shares_insert_manager ON public.expense_shares;
DROP POLICY IF EXISTS expense_shares_update_manager ON public.expense_shares;
DROP POLICY IF EXISTS expense_shares_delete_manager ON public.expense_shares;
DROP POLICY IF EXISTS expense_shares_select_group_member ON public.expense_shares;
DROP POLICY IF EXISTS expense_shares_insert_payer_admin ON public.expense_shares;
DROP POLICY IF EXISTS expense_shares_update_settlement ON public.expense_shares;
DROP POLICY IF EXISTS expense_shares_delete_payer_admin ON public.expense_shares;
--> statement-breakpoint
CREATE POLICY groups_select_member ON public.groups FOR SELECT TO finpilot_app
USING (public.is_group_member(id, NULLIF(current_setting('app.current_user_id', true), '')::uuid));
CREATE POLICY groups_insert_creator ON public.groups FOR INSERT TO finpilot_app
WITH CHECK (created_by = NULLIF(current_setting('app.current_user_id', true), '')::uuid);
CREATE POLICY groups_update_admin ON public.groups FOR UPDATE TO finpilot_app
USING (public.is_group_admin(id, NULLIF(current_setting('app.current_user_id', true), '')::uuid))
WITH CHECK (public.is_group_admin(id, NULLIF(current_setting('app.current_user_id', true), '')::uuid));
CREATE POLICY groups_delete_admin ON public.groups FOR DELETE TO finpilot_app
USING (public.is_group_admin(id, NULLIF(current_setting('app.current_user_id', true), '')::uuid));
--> statement-breakpoint
CREATE POLICY group_members_select_group ON public.group_members FOR SELECT TO finpilot_app
USING (public.is_group_member(group_id, NULLIF(current_setting('app.current_user_id', true), '')::uuid));
CREATE POLICY group_members_insert_admin ON public.group_members FOR INSERT TO finpilot_app
WITH CHECK (public.is_group_admin(group_id, NULLIF(current_setting('app.current_user_id', true), '')::uuid));
CREATE POLICY group_members_update_admin ON public.group_members FOR UPDATE TO finpilot_app
USING (public.is_group_admin(group_id, NULLIF(current_setting('app.current_user_id', true), '')::uuid))
WITH CHECK (public.is_group_admin(group_id, NULLIF(current_setting('app.current_user_id', true), '')::uuid));
CREATE POLICY group_members_delete_admin ON public.group_members FOR DELETE TO finpilot_app
USING (public.is_group_admin(group_id, NULLIF(current_setting('app.current_user_id', true), '')::uuid));
--> statement-breakpoint
CREATE POLICY group_expenses_select_member ON public.group_expenses FOR SELECT TO finpilot_app
USING (public.is_group_member(group_id, NULLIF(current_setting('app.current_user_id', true), '')::uuid));
CREATE POLICY group_expenses_insert_member ON public.group_expenses FOR INSERT TO finpilot_app
WITH CHECK (
  public.is_group_member(group_id, NULLIF(current_setting('app.current_user_id', true), '')::uuid)
  AND public.is_group_member(group_id, paid_by)
);
CREATE POLICY group_expenses_update_payer_admin ON public.group_expenses FOR UPDATE TO finpilot_app
USING (
  public.is_group_member(group_id, NULLIF(current_setting('app.current_user_id', true), '')::uuid)
  AND (paid_by = NULLIF(current_setting('app.current_user_id', true), '')::uuid
       OR public.is_group_admin(group_id, NULLIF(current_setting('app.current_user_id', true), '')::uuid))
)
WITH CHECK (
  public.is_group_member(group_id, NULLIF(current_setting('app.current_user_id', true), '')::uuid)
  AND (paid_by = NULLIF(current_setting('app.current_user_id', true), '')::uuid
       OR public.is_group_admin(group_id, NULLIF(current_setting('app.current_user_id', true), '')::uuid))
  AND public.is_group_member(group_id, paid_by)
);
CREATE POLICY group_expenses_delete_admin ON public.group_expenses FOR DELETE TO finpilot_app
USING (public.is_group_admin(group_id, NULLIF(current_setting('app.current_user_id', true), '')::uuid));
--> statement-breakpoint
CREATE POLICY expense_shares_select_group_member ON public.expense_shares FOR SELECT TO finpilot_app
USING (EXISTS (
  SELECT 1 FROM public.group_expenses ge
  WHERE ge.id = expense_id
    AND public.is_group_member(ge.group_id, NULLIF(current_setting('app.current_user_id', true), '')::uuid)
));
CREATE POLICY expense_shares_insert_payer_admin ON public.expense_shares FOR INSERT TO finpilot_app
WITH CHECK (
  EXISTS (SELECT 1 FROM public.group_expenses ge
    WHERE ge.id = expense_id
      AND public.is_group_member(ge.group_id, NULLIF(current_setting('app.current_user_id', true), '')::uuid)
      AND (ge.paid_by = NULLIF(current_setting('app.current_user_id', true), '')::uuid
           OR public.is_group_admin(ge.group_id, NULLIF(current_setting('app.current_user_id', true), '')::uuid)))
  AND public.is_group_expense_recipient_member(expense_id, user_id)
);
CREATE POLICY expense_shares_update_settlement ON public.expense_shares FOR UPDATE TO finpilot_app
USING (EXISTS (
  SELECT 1 FROM public.group_expenses ge
  WHERE ge.id = expense_id
    AND public.is_group_member(ge.group_id, NULLIF(current_setting('app.current_user_id', true), '')::uuid)
    AND (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
         OR ge.paid_by = NULLIF(current_setting('app.current_user_id', true), '')::uuid
         OR public.is_group_admin(ge.group_id, NULLIF(current_setting('app.current_user_id', true), '')::uuid))
))
WITH CHECK (
  EXISTS (SELECT 1 FROM public.group_expenses ge
    WHERE ge.id = expense_id
      AND public.is_group_member(ge.group_id, NULLIF(current_setting('app.current_user_id', true), '')::uuid)
      AND (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
           OR ge.paid_by = NULLIF(current_setting('app.current_user_id', true), '')::uuid
           OR public.is_group_admin(ge.group_id, NULLIF(current_setting('app.current_user_id', true), '')::uuid)))
  AND public.is_group_expense_recipient_member(expense_id, user_id)
);
CREATE POLICY expense_shares_delete_payer_admin ON public.expense_shares FOR DELETE TO finpilot_app
USING (EXISTS (
  SELECT 1 FROM public.group_expenses ge
  WHERE ge.id = expense_id
    AND public.is_group_member(ge.group_id, NULLIF(current_setting('app.current_user_id', true), '')::uuid)
    AND (ge.paid_by = NULLIF(current_setting('app.current_user_id', true), '')::uuid
         OR public.is_group_admin(ge.group_id, NULLIF(current_setting('app.current_user_id', true), '')::uuid))
));
