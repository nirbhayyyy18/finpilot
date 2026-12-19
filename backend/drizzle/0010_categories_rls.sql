ALTER TABLE "categories" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "categories_select_accessible" ON "categories" AS PERMISSIVE FOR SELECT TO "finpilot_app" USING (
        "categories"."user_id" IS NULL
        OR "categories"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid

      );--> statement-breakpoint
CREATE POLICY "categories_insert_own" ON "categories" AS PERMISSIVE FOR INSERT TO "finpilot_app" WITH CHECK ("categories"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "categories_update_own" ON "categories" AS PERMISSIVE FOR UPDATE TO "finpilot_app" USING ("categories"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
) WITH CHECK ("categories"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);--> statement-breakpoint
CREATE POLICY "categories_delete_own" ON "categories" AS PERMISSIVE FOR DELETE TO "finpilot_app" USING ("categories"."user_id" = 
  NULLIF(current_setting('app.current_user_id', true), '')::uuid
);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.enforce_category_parent_ownership()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
DECLARE
    parent_user_id UUID;
BEGIN
    IF NEW.parent_id IS NOT NULL THEN
        SELECT c.user_id
        INTO parent_user_id
        FROM public.categories AS c
        WHERE c.id = NEW.parent_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION
                'Parent category does not exist or is not accessible';
        END IF;

        IF parent_user_id IS NOT NULL
           AND parent_user_id IS DISTINCT FROM NEW.user_id THEN
            RAISE EXCEPTION
                'Cannot assign another user category as parent';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;--> statement-breakpoint

REVOKE ALL ON FUNCTION public.enforce_category_parent_ownership() FROM PUBLIC;--> statement-breakpoint

CREATE TRIGGER categories_parent_ownership_guard
BEFORE INSERT OR UPDATE OF parent_id, user_id
ON public.categories
FOR EACH ROW
EXECUTE FUNCTION public.enforce_category_parent_ownership();