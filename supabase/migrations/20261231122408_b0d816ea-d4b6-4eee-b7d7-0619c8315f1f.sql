CREATE TABLE public.warehouses(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), admin_id uuid NOT NULL, name text NOT NULL, location text NOT NULL DEFAULT '', floor text NOT NULL DEFAULT '', note text NOT NULL DEFAULT '', deleted_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT,INSERT,UPDATE ON public.warehouses TO authenticated; GRANT ALL ON public.warehouses TO service_role;
ALTER TABLE public.warehouses ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.warehouse_members(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),admin_id uuid NOT NULL,warehouse_id uuid NOT NULL REFERENCES public.warehouses(id),profile_id uuid NOT NULL REFERENCES public.profiles(id),deleted_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(warehouse_id,profile_id));
GRANT SELECT,INSERT,UPDATE ON public.warehouse_members TO authenticated; GRANT ALL ON public.warehouse_members TO service_role;
ALTER TABLE public.warehouse_members ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.warehouse_shops(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),admin_id uuid NOT NULL,warehouse_id uuid NOT NULL REFERENCES public.warehouses(id),shop_id uuid NOT NULL REFERENCES public.shops(id),deleted_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(warehouse_id,shop_id));
GRANT SELECT,INSERT,UPDATE ON public.warehouse_shops TO authenticated; GRANT ALL ON public.warehouse_shops TO service_role;
ALTER TABLE public.warehouse_shops ENABLE ROW LEVEL SECURITY;
CREATE TABLE public.warehouse_categories(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),admin_id uuid NOT NULL,warehouse_id uuid NOT NULL REFERENCES public.warehouses(id),category text NOT NULL,deleted_at timestamptz,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(warehouse_id,category));
GRANT SELECT,INSERT,UPDATE ON public.warehouse_categories TO authenticated; GRANT ALL ON public.warehouse_categories TO service_role;
ALTER TABLE public.warehouse_categories ENABLE ROW LEVEL SECURITY;
CREATE INDEX warehouses_admin_idx ON public.warehouses(admin_id);
CREATE INDEX warehouse_members_profile_idx ON public.warehouse_members(profile_id,warehouse_id);
CREATE INDEX warehouse_shops_shop_idx ON public.warehouse_shops(shop_id,warehouse_id);
CREATE INDEX warehouse_categories_warehouse_idx ON public.warehouse_categories(warehouse_id);
CREATE INDEX warehouse_members_admin_idx ON public.warehouse_members(admin_id);
CREATE INDEX warehouse_shops_admin_idx ON public.warehouse_shops(admin_id);
CREATE INDEX warehouse_categories_admin_idx ON public.warehouse_categories(admin_id);
ALTER TABLE public.stock_items ADD COLUMN warehouse_id uuid REFERENCES public.warehouses(id);
ALTER TABLE public.stock_requirements ADD COLUMN warehouse_id uuid REFERENCES public.warehouses(id);
CREATE INDEX stock_items_warehouse_idx ON public.stock_items(warehouse_id);
CREATE INDEX stock_requirements_warehouse_idx ON public.stock_requirements(warehouse_id);

CREATE OR REPLACE FUNCTION private.warehouse_access(_warehouse uuid,_write boolean DEFAULT false) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT NOT private.password_change_pending() AND EXISTS(SELECT 1 FROM public.warehouses w WHERE w.id=_warehouse AND w.deleted_at IS NULL AND w.admin_id=public.get_user_admin_id_secure(auth.uid()) AND (
 public.get_user_role_secure(auth.uid())='admin' OR EXISTS(SELECT 1 FROM public.warehouse_members m JOIN public.user_roles r ON r.user_id=m.profile_id WHERE m.warehouse_id=w.id AND m.profile_id=auth.uid() AND m.deleted_at IS NULL AND r.role IN ('warehouse','manager')) OR
 (NOT _write AND public.get_user_role_secure(auth.uid()) IN ('user','manager') AND EXISTS(SELECT 1 FROM public.warehouse_shops s WHERE s.warehouse_id=w.id AND s.deleted_at IS NULL AND s.shop_id=public.get_user_shop_id_secure(auth.uid())))))
$$;
REVOKE ALL ON FUNCTION private.warehouse_access(uuid,boolean) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION private.warehouse_access(uuid,boolean) TO authenticated,service_role;
CREATE OR REPLACE FUNCTION public.warehouse_access(_warehouse uuid,_write boolean DEFAULT false) RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$ SELECT private.warehouse_access(_warehouse,_write) $$;
REVOKE ALL ON FUNCTION public.warehouse_access(uuid,boolean) FROM PUBLIC,anon;GRANT EXECUTE ON FUNCTION public.warehouse_access(uuid,boolean) TO authenticated,service_role;

DO $$ DECLARE t text; BEGIN FOREACH t IN ARRAY ARRAY['warehouses','warehouse_members','warehouse_shops','warehouse_categories'] LOOP
 EXECUTE format('CREATE POLICY warehouse_admin_manage ON public.%I FOR ALL TO authenticated USING (admin_id=public.get_user_admin_id_secure((SELECT auth.uid())) AND public.get_user_role_secure((SELECT auth.uid()))=''admin'') WITH CHECK (admin_id=public.get_user_admin_id_secure((SELECT auth.uid())) AND public.get_user_role_secure((SELECT auth.uid()))=''admin'')',t);
 EXECUTE format('CREATE POLICY password_change_gate ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (NOT (SELECT private.password_change_pending())) WITH CHECK (NOT (SELECT private.password_change_pending()))',t);
 EXECUTE format('CREATE TRIGGER update_warehouse_timestamp BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column()',t);
 END LOOP; END $$;
CREATE POLICY warehouses_assigned_read ON public.warehouses FOR SELECT TO authenticated USING(public.warehouse_access(id,false));
CREATE POLICY warehouse_members_self_read ON public.warehouse_members FOR SELECT TO authenticated USING(profile_id=(SELECT auth.uid()) AND deleted_at IS NULL AND public.warehouse_access(warehouse_id,false));
CREATE POLICY warehouse_shops_assigned_read ON public.warehouse_shops FOR SELECT TO authenticated USING(public.warehouse_access(warehouse_id,false));
CREATE POLICY warehouse_categories_assigned_read ON public.warehouse_categories FOR SELECT TO authenticated USING(public.warehouse_access(warehouse_id,false));

CREATE OR REPLACE FUNCTION public.guard_warehouse_assignment() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='public' AS $$
DECLARE owner uuid;
BEGIN
 SELECT admin_id INTO owner FROM public.warehouses WHERE id=NEW.warehouse_id AND deleted_at IS NULL;
 IF owner IS NULL THEN RAISE EXCEPTION 'Choose an active warehouse'; END IF;
 NEW.admin_id:=owner;
 IF TG_TABLE_NAME='warehouse_members' AND NOT EXISTS(SELECT 1 FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id WHERE p.id=NEW.profile_id AND p.admin_id=owner AND p.deleted_at IS NULL AND r.role IN ('warehouse','manager')) THEN RAISE EXCEPTION 'Assign a warehouse staff member or manager from this organisation'; END IF;
 IF TG_TABLE_NAME='warehouse_shops' AND NOT EXISTS(SELECT 1 FROM public.shops s WHERE s.id=NEW.shop_id AND s.admin_id=owner AND s.deleted_at IS NULL) THEN RAISE EXCEPTION 'Shop belongs to another organisation'; END IF;
 IF TG_TABLE_NAME='warehouse_categories' THEN NEW.category:=trim(NEW.category); IF length(NEW.category)=0 OR length(NEW.category)>200 THEN RAISE EXCEPTION 'Choose a valid category'; END IF; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_warehouse_assignment() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER guard_warehouse_member BEFORE INSERT OR UPDATE ON public.warehouse_members FOR EACH ROW EXECUTE FUNCTION public.guard_warehouse_assignment();
CREATE TRIGGER guard_warehouse_shop BEFORE INSERT OR UPDATE ON public.warehouse_shops FOR EACH ROW EXECUTE FUNCTION public.guard_warehouse_assignment();
CREATE TRIGGER guard_warehouse_category BEFORE INSERT OR UPDATE ON public.warehouse_categories FOR EACH ROW EXECUTE FUNCTION public.guard_warehouse_assignment();

CREATE OR REPLACE FUNCTION private.warehouse_serves(_warehouse uuid,_shop uuid,_category text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.warehouses w JOIN public.warehouse_shops s ON s.warehouse_id=w.id JOIN public.warehouse_categories c ON c.warehouse_id=w.id WHERE w.id=_warehouse AND w.deleted_at IS NULL AND s.deleted_at IS NULL AND c.deleted_at IS NULL AND s.shop_id=_shop AND lower(trim(c.category))=lower(trim(_category)))
$$;
REVOKE ALL ON FUNCTION private.warehouse_serves(uuid,uuid,text) FROM PUBLIC,anon;GRANT EXECUTE ON FUNCTION private.warehouse_serves(uuid,uuid,text) TO authenticated,service_role;

-- Keep legacy category routes for existing requests, while new warehouse assignments also authorize category handling.
CREATE OR REPLACE FUNCTION public.can_fulfil_category(_admin_id uuid,_shop_id uuid,_category text) RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT NOT private.password_change_pending() AND (_admin_id=public.get_user_admin_id_secure(auth.uid())) AND (public.get_user_role_secure(auth.uid())='admin' OR
 EXISTS(SELECT 1 FROM public.warehouses w WHERE w.admin_id=_admin_id AND public.warehouse_access(w.id,true) AND private.warehouse_serves(w.id,_shop_id,_category)) OR
 (public.get_user_role_secure(auth.uid())='warehouse' AND NOT EXISTS(SELECT 1 FROM public.warehouses w WHERE w.admin_id=_admin_id AND w.deleted_at IS NULL) AND EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=auth.uid() AND (p.warehouse_all_shops OR _shop_id=ANY(p.warehouse_shop_ids))) AND EXISTS(SELECT 1 FROM public.warehouse_category_routes c WHERE c.admin_id=_admin_id AND c.warehouse_id=auth.uid() AND c.deleted_at IS NULL AND lower(trim(c.category))=lower(trim(_category)))))
$$;

CREATE OR REPLACE FUNCTION private.scoped_requirement(_admin uuid,_shop uuid,_requester uuid,_category text,_warehouse uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT NOT private.password_change_pending() AND _admin=public.get_user_admin_id_secure(auth.uid()) AND (
 public.get_user_role_secure(auth.uid())='admin' OR
 (public.get_user_role_secure(auth.uid())='user' AND _requester=auth.uid() AND public.can_operate_shop(_admin,_shop)) OR
 (public.get_user_role_secure(auth.uid())='manager' AND public.can_operate_shop(_admin,_shop)) OR
 (_warehouse IS NOT NULL AND public.warehouse_access(_warehouse,true) AND private.warehouse_serves(_warehouse,_shop,_category)) OR
 (_warehouse IS NULL AND public.can_fulfil_category(_admin,_shop,_category)))
$$;
REVOKE ALL ON FUNCTION private.scoped_requirement(uuid,uuid,uuid,text,uuid) FROM PUBLIC,anon;GRANT EXECUTE ON FUNCTION private.scoped_requirement(uuid,uuid,uuid,text,uuid) TO authenticated,service_role;
CREATE OR REPLACE FUNCTION public.scoped_requirement(_admin uuid,_shop uuid,_requester uuid,_category text,_warehouse uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$ SELECT private.scoped_requirement(_admin,_shop,_requester,_category,_warehouse) $$;
REVOKE ALL ON FUNCTION public.scoped_requirement(uuid,uuid,uuid,text,uuid) FROM PUBLIC,anon;GRANT EXECUTE ON FUNCTION public.scoped_requirement(uuid,uuid,uuid,text,uuid) TO authenticated,service_role;
ALTER POLICY requirements_select ON public.stock_requirements USING( public.tenant_feature_enabled(admin_id,'requirements') AND public.scoped_requirement(admin_id,shop_id,requested_by,category,warehouse_id));
ALTER POLICY requirements_update ON public.stock_requirements USING( public.tenant_feature_enabled(admin_id,'requirements') AND public.scoped_requirement(admin_id,shop_id,requested_by,category,warehouse_id)) WITH CHECK(public.tenant_feature_enabled(admin_id,'requirements') AND public.scoped_requirement(admin_id,shop_id,requested_by,category,warehouse_id));

DROP POLICY stock_items_write ON public.stock_items;
ALTER POLICY stock_items_select ON public.stock_items TO authenticated USING(admin_id=public.get_user_admin_id_secure((SELECT auth.uid())) AND (public.get_user_role_secure((SELECT auth.uid()))='admin' OR public.warehouse_access(warehouse_id,false)));
CREATE POLICY stock_items_insert_scoped ON public.stock_items FOR INSERT TO authenticated WITH CHECK(admin_id=public.get_user_admin_id_secure((SELECT auth.uid())) AND (public.get_user_role_secure((SELECT auth.uid()))='admin' OR public.warehouse_access(warehouse_id,true)));
CREATE POLICY stock_items_update_scoped ON public.stock_items FOR UPDATE TO authenticated USING(admin_id=public.get_user_admin_id_secure((SELECT auth.uid())) AND (public.get_user_role_secure((SELECT auth.uid()))='admin' OR public.warehouse_access(warehouse_id,true))) WITH CHECK(admin_id=public.get_user_admin_id_secure((SELECT auth.uid())) AND (public.get_user_role_secure((SELECT auth.uid()))='admin' OR public.warehouse_access(warehouse_id,true)));
CREATE POLICY stock_items_delete_scoped ON public.stock_items FOR DELETE TO authenticated USING(admin_id=public.get_user_admin_id_secure((SELECT auth.uid())) AND (public.get_user_role_secure((SELECT auth.uid()))='admin' OR public.warehouse_access(warehouse_id,true)));

CREATE OR REPLACE FUNCTION public.guard_warehouse_record() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='public' AS $$
DECLARE owner uuid; matches uuid[]; actor text;
BEGIN
 actor:=public.get_user_role_secure(auth.uid());
 IF TG_OP='UPDATE' THEN
  IF TG_TABLE_NAME='stock_requirements' THEN
   IF OLD.status IN ('received','rejected') AND NEW.warehouse_id IS DISTINCT FROM OLD.warehouse_id THEN RAISE EXCEPTION 'Completed requests cannot be rerouted'; END IF;
   IF NEW.warehouse_id IS DISTINCT FROM OLD.warehouse_id AND actor IS DISTINCT FROM 'admin' AND auth.role()<>'service_role' THEN RAISE EXCEPTION 'Only the admin can reroute a request'; END IF;
   IF NEW.status IN ('packed','moved','rejected') AND (NEW.status IS DISTINCT FROM OLD.status OR NEW.availability_status IS DISTINCT FROM OLD.availability_status) AND OLD.warehouse_id IS NOT NULL AND NOT public.warehouse_access(OLD.warehouse_id,true) AND auth.role()<>'service_role' THEN RAISE EXCEPTION 'Only assigned warehouse handlers can fulfil this request'; END IF;
  ELSIF NEW.warehouse_id IS DISTINCT FROM OLD.warehouse_id AND actor IS DISTINCT FROM 'admin' AND auth.role()<>'service_role' THEN RAISE EXCEPTION 'Only the admin can move stock between warehouses'; END IF;
 END IF;
 IF TG_TABLE_NAME='stock_requirements' AND TG_OP='INSERT' AND NEW.warehouse_id IS NULL THEN
  SELECT array_agg(w.id) INTO matches FROM public.warehouses w WHERE w.admin_id=NEW.admin_id AND w.deleted_at IS NULL AND private.warehouse_serves(w.id,NEW.shop_id,NEW.category);
  IF array_length(matches,1)=1 THEN NEW.warehouse_id:=matches[1]; ELSIF array_length(matches,1)>1 THEN RAISE EXCEPTION 'More than one warehouse serves this item. Choose its destination.'; END IF;
 END IF;
 IF NEW.warehouse_id IS NULL THEN RETURN NEW; END IF;
 SELECT admin_id INTO owner FROM public.warehouses WHERE id=NEW.warehouse_id AND deleted_at IS NULL;
 IF owner IS NULL OR owner<>NEW.admin_id THEN RAISE EXCEPTION 'Warehouse belongs to another organisation or is inactive'; END IF;
 IF TG_TABLE_NAME='stock_requirements' AND NOT private.warehouse_serves(NEW.warehouse_id,NEW.shop_id,NEW.category) THEN RAISE EXCEPTION 'Warehouse does not serve this category and shop'; END IF;
 IF TG_TABLE_NAME='stock_items' AND NOT EXISTS(SELECT 1 FROM public.warehouse_categories c WHERE c.warehouse_id=NEW.warehouse_id AND c.deleted_at IS NULL AND lower(trim(c.category))=lower(trim(NEW.category))) THEN RAISE EXCEPTION 'Category is not handled by this warehouse'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_warehouse_record() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER z_guard_requirement_warehouse BEFORE INSERT OR UPDATE ON public.stock_requirements FOR EACH ROW EXECUTE FUNCTION public.guard_warehouse_record();
CREATE TRIGGER guard_stock_warehouse BEFORE INSERT OR UPDATE ON public.stock_items FOR EACH ROW EXECUTE FUNCTION public.guard_warehouse_record();

CREATE OR REPLACE FUNCTION public.guard_visit_option_shop() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='public' AS $$
DECLARE record_shop uuid; option_id uuid;
BEGIN
 IF auth.uid() IS NULL THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND NEW.custom_field_option_id IS NOT DISTINCT FROM OLD.custom_field_option_id AND NEW.value IS NOT DISTINCT FROM OLD.value THEN RETURN NEW; END IF;
 option_id:=NEW.custom_field_option_id;
 IF NEW.gd_entry_id IS NOT NULL THEN SELECT shop_id INTO record_shop FROM public.goods_damaged_entries WHERE id=NEW.gd_entry_id;
 ELSIF NEW.requirement_id IS NOT NULL THEN
  SELECT shop_id INTO record_shop FROM public.stock_requirements WHERE id=NEW.requirement_id;
  IF option_id IS NULL THEN SELECT id INTO option_id FROM public.custom_field_options WHERE custom_field_id=NEW.custom_field_id AND value=NEW.value AND deleted_at IS NULL LIMIT 1; END IF;
 END IF;
 IF record_shop IS NULL OR option_id IS NULL THEN RETURN NEW; END IF;
 IF EXISTS(SELECT 1 FROM public.option_shop_links l WHERE l.custom_field_option_id=option_id) AND NOT EXISTS(SELECT 1 FROM public.option_shop_links l WHERE l.custom_field_option_id=option_id AND l.shop_id=record_shop) THEN RAISE EXCEPTION 'This option is not available at this shop'; END IF;
 RETURN NEW;
END $$;