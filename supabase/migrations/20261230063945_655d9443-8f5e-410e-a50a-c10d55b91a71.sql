CREATE TABLE public.option_shop_links (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  admin_id uuid NOT NULL,
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  custom_field_option_id uuid NOT NULL REFERENCES public.custom_field_options(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (shop_id, custom_field_option_id)
);
CREATE INDEX option_shop_links_admin_idx ON public.option_shop_links (admin_id);
CREATE INDEX option_shop_links_option_idx ON public.option_shop_links (custom_field_option_id);

GRANT SELECT, INSERT, DELETE ON public.option_shop_links TO authenticated;
GRANT ALL ON public.option_shop_links TO service_role;

ALTER TABLE public.option_shop_links ENABLE ROW LEVEL SECURITY;

CREATE POLICY option_shop_links_read ON public.option_shop_links FOR SELECT TO authenticated
  USING (admin_id = public.get_user_admin_id_secure((SELECT auth.uid())));
CREATE POLICY option_shop_links_insert ON public.option_shop_links FOR INSERT TO authenticated
  WITH CHECK (admin_id = public.get_user_admin_id_secure((SELECT auth.uid())) AND public.get_user_role_secure((SELECT auth.uid())) = 'admin');
CREATE POLICY option_shop_links_delete ON public.option_shop_links FOR DELETE TO authenticated
  USING (admin_id = public.get_user_admin_id_secure((SELECT auth.uid())) AND public.get_user_role_secure((SELECT auth.uid())) = 'admin');
CREATE POLICY password_change_gate ON public.option_shop_links AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (SELECT private.password_change_pending()))
  WITH CHECK (NOT (SELECT private.password_change_pending()));

-- A link must join a shop and an option of the same organisation, and never the shop field itself.
CREATE OR REPLACE FUNCTION public.guard_option_shop_link() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE shop_admin uuid; field_admin uuid; field_key text; field_name text;
BEGIN
  SELECT admin_id INTO shop_admin FROM public.shops WHERE id = NEW.shop_id AND deleted_at IS NULL;
  SELECT f.admin_id, f.standard_key, lower(trim(f.name)) INTO field_admin, field_key, field_name
    FROM public.custom_field_options o JOIN public.custom_fields f ON f.id = o.custom_field_id
    WHERE o.id = NEW.custom_field_option_id AND o.deleted_at IS NULL AND f.deleted_at IS NULL;
  IF shop_admin IS NULL OR field_admin IS NULL OR shop_admin <> field_admin THEN
    RAISE EXCEPTION 'Shop and option must belong to the same organisation';
  END IF;
  IF field_key = 'shop' OR field_name = 'shop' THEN
    RAISE EXCEPTION 'The shop field cannot be mapped to shops';
  END IF;
  NEW.admin_id := shop_admin;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_option_shop_link() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER guard_option_shop_link_trg BEFORE INSERT OR UPDATE ON public.option_shop_links
  FOR EACH ROW EXECUTE FUNCTION public.guard_option_shop_link();

-- A visit may only use options that are available at its shop.
CREATE OR REPLACE FUNCTION public.guard_visit_option_shop() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE visit_shop uuid;
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NEW.custom_field_option_id IS NULL OR NEW.gd_entry_id IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.custom_field_option_id IS NOT DISTINCT FROM OLD.custom_field_option_id THEN RETURN NEW; END IF;
  SELECT shop_id INTO visit_shop FROM public.goods_damaged_entries WHERE id = NEW.gd_entry_id;
  IF visit_shop IS NULL THEN RETURN NEW; END IF;
  IF EXISTS (SELECT 1 FROM public.option_shop_links l WHERE l.custom_field_option_id = NEW.custom_field_option_id)
     AND NOT EXISTS (SELECT 1 FROM public.option_shop_links l WHERE l.custom_field_option_id = NEW.custom_field_option_id AND l.shop_id = visit_shop) THEN
    RAISE EXCEPTION 'This option is not available at this shop';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_visit_option_shop() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER z_guard_visit_option_shop BEFORE INSERT OR UPDATE ON public.gd_entry_custom_values
  FOR EACH ROW EXECUTE FUNCTION public.guard_visit_option_shop();

-- Warehouse staff limit, checked on every path that makes someone warehouse staff.
CREATE OR REPLACE FUNCTION public.enforce_warehouse_staff_limit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE lim integer; used bigint;
BEGIN
  IF NEW.role IS DISTINCT FROM 'warehouse' OR NEW.deleted_at IS NOT NULL OR NEW.admin_id IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.role = 'warehouse' AND OLD.deleted_at IS NULL AND OLD.admin_id IS NOT DISTINCT FROM NEW.admin_id THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('warehouse_limit:' || NEW.admin_id::text, 0));
  SELECT COALESCE(max_warehouse_users, 3) INTO lim FROM public.profiles WHERE id = NEW.admin_id;
  SELECT count(*) INTO used FROM public.profiles
    WHERE admin_id = NEW.admin_id AND role = 'warehouse' AND deleted_at IS NULL AND id <> NEW.id;
  IF used >= COALESCE(lim, 3) THEN
    RAISE EXCEPTION 'Warehouse staff limit reached (%). Ask the super admin to raise it.', COALESCE(lim, 3);
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.enforce_warehouse_staff_limit() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER enforce_warehouse_staff_limit_trg BEFORE INSERT OR UPDATE OF role, deleted_at, admin_id ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.enforce_warehouse_staff_limit();