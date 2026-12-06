CREATE TABLE public.user_roles (user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE, role text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.user_roles TO authenticated; GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY user_roles_read ON public.user_roles FOR SELECT TO authenticated USING (user_id = auth.uid());
INSERT INTO public.user_roles(user_id, role) SELECT id, role FROM public.profiles;
CREATE OR REPLACE FUNCTION public.get_user_role_secure(user_uuid uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT r.role FROM public.user_roles r JOIN public.profiles p ON p.id=r.user_id WHERE p.id=user_uuid AND p.status='active' AND p.deleted_at IS NULL AND (p.admin_id IS NULL OR p.admin_id=p.id OR EXISTS(SELECT 1 FROM public.profiles a WHERE a.id=p.admin_id AND a.status='active' AND a.deleted_at IS NULL)) AND (user_uuid=auth.uid() OR auth.role()='service_role') LIMIT 1 $$;
CREATE OR REPLACE FUNCTION public.get_user_admin_id_secure(user_uuid uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT CASE WHEN r.role IN ('admin','super_admin') THEN p.id ELSE p.admin_id END FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id WHERE p.id=user_uuid AND p.status='active' AND p.deleted_at IS NULL AND (p.admin_id IS NULL OR p.admin_id=p.id OR EXISTS(SELECT 1 FROM public.profiles a WHERE a.id=p.admin_id AND a.status='active' AND a.deleted_at IS NULL)) AND (user_uuid=auth.uid() OR auth.role()='service_role') LIMIT 1 $$;
CREATE OR REPLACE FUNCTION public.is_super_admin(user_uuid uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT COALESCE(public.get_user_role_secure(user_uuid)='super_admin',false) $$;
CREATE OR REPLACE FUNCTION public.sync_protected_user_role() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN
IF TG_OP='UPDATE' AND NEW.role IS DISTINCT FROM OLD.role AND auth.role() IS DISTINCT FROM 'service_role' THEN
 IF NOT public.is_super_admin(auth.uid()) AND NOT (public.get_user_role_secure(auth.uid())='admin' AND OLD.admin_id=auth.uid() AND NEW.admin_id=OLD.admin_id AND NEW.id<>auth.uid() AND NEW.role IN ('user','manager','warehouse')) THEN RAISE EXCEPTION 'Role assignment denied'; END IF;
END IF;
IF TG_OP='INSERT' AND auth.role() IS DISTINCT FROM 'service_role' AND NEW.role IS DISTINCT FROM 'admin' THEN RAISE EXCEPTION 'Role provisioning denied'; END IF;
INSERT INTO public.user_roles(user_id,role) VALUES(NEW.id,NEW.role) ON CONFLICT(user_id) DO UPDATE SET role=EXCLUDED.role,updated_at=now(); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.sync_protected_user_role() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER sync_protected_role AFTER INSERT OR UPDATE OF role ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.sync_protected_user_role();
ALTER POLICY profiles_admin_update_tenant ON public.profiles WITH CHECK (public.is_super_admin(auth.uid()) OR (public.get_user_role_secure(auth.uid())='admin' AND admin_id=public.get_user_admin_id_secure(auth.uid()) AND id<>auth.uid() AND role IN ('manager','user','warehouse')));
CREATE TABLE public.warehouse_category_routes (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), admin_id uuid NOT NULL, warehouse_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE, category text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(admin_id,warehouse_id,category));
GRANT SELECT,INSERT,UPDATE,DELETE ON public.warehouse_category_routes TO authenticated; GRANT ALL ON public.warehouse_category_routes TO service_role;
ALTER TABLE public.warehouse_category_routes ENABLE ROW LEVEL SECURITY;
CREATE POLICY warehouse_routes_read ON public.warehouse_category_routes FOR SELECT TO authenticated USING (admin_id=public.get_user_admin_id_secure(auth.uid()));
CREATE POLICY warehouse_routes_manage ON public.warehouse_category_routes FOR ALL TO authenticated USING (admin_id=public.get_user_admin_id_secure(auth.uid()) AND public.get_user_role_secure(auth.uid())='admin') WITH CHECK (admin_id=public.get_user_admin_id_secure(auth.uid()) AND public.get_user_role_secure(auth.uid())='admin');
CREATE TRIGGER warehouse_routes_updated BEFORE UPDATE ON public.warehouse_category_routes FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE OR REPLACE FUNCTION public.can_operate_shop(_admin_id uuid,_shop_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT public.get_user_role_secure(auth.uid()) IS NOT NULL AND EXISTS(SELECT 1 FROM public.shops s WHERE s.id=_shop_id AND s.admin_id=_admin_id AND s.deleted_at IS NULL) AND (public.is_super_admin(auth.uid()) OR (_admin_id=public.get_user_admin_id_secure(auth.uid()) AND (public.get_user_role_secure(auth.uid())='admin' OR (public.get_user_role_secure(auth.uid()) IN ('manager','user') AND _shop_id=public.get_user_shop_id_secure(auth.uid()))))) $$;
REVOKE ALL ON FUNCTION public.can_operate_shop(uuid,uuid) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.can_operate_shop(uuid,uuid) TO authenticated,service_role;
CREATE OR REPLACE FUNCTION public.can_fulfil_category(_admin_id uuid,_shop_id uuid,_category text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT public.is_super_admin(auth.uid()) OR (_admin_id=public.get_user_admin_id_secure(auth.uid()) AND (public.get_user_role_secure(auth.uid())='admin' OR (public.get_user_role_secure(auth.uid())='warehouse' AND EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=auth.uid() AND (p.warehouse_all_shops OR _shop_id=ANY(p.warehouse_shop_ids))) AND EXISTS(SELECT 1 FROM public.warehouse_category_routes w WHERE w.admin_id=_admin_id AND w.warehouse_id=auth.uid() AND lower(btrim(w.category))=lower(btrim(_category)))))) $$;
REVOKE ALL ON FUNCTION public.can_fulfil_category(uuid,uuid,text) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.can_fulfil_category(uuid,uuid,text) TO authenticated,service_role;
ALTER POLICY requirements_select ON public.stock_requirements USING (public.can_operate_shop(admin_id,shop_id) OR public.can_fulfil_category(admin_id,shop_id,category));
ALTER POLICY requirements_insert ON public.stock_requirements WITH CHECK (requested_by=auth.uid() AND admin_id=public.get_user_admin_id_secure(auth.uid()) AND public.can_operate_shop(admin_id,shop_id));
ALTER POLICY requirements_update ON public.stock_requirements USING (public.can_operate_shop(admin_id,shop_id) OR public.can_fulfil_category(admin_id,shop_id,category)) WITH CHECK (public.can_operate_shop(admin_id,shop_id) OR public.can_fulfil_category(admin_id,shop_id,category));
ALTER POLICY gd_entries_user_own ON public.goods_damaged_entries USING (public.get_user_role_secure(auth.uid())='user' AND employee_id=auth.uid() AND public.can_operate_shop(admin_id,shop_id)) WITH CHECK (public.get_user_role_secure(auth.uid())='user' AND employee_id=auth.uid() AND public.can_operate_shop(admin_id,shop_id));
ALTER POLICY follow_ups_insert ON public.follow_ups WITH CHECK (sent_by=auth.uid() AND public.can_operate_shop(admin_id,shop_id));
ALTER POLICY follow_ups_select ON public.follow_ups USING (public.can_operate_shop(admin_id,shop_id));
ALTER POLICY follow_ups_update ON public.follow_ups USING (public.can_operate_shop(admin_id,shop_id)) WITH CHECK (public.can_operate_shop(admin_id,shop_id));
CREATE OR REPLACE FUNCTION public.validate_operational_assignment() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE actor_role text; BEGIN
IF TG_TABLE_NAME='warehouse_category_routes' THEN
 IF NOT EXISTS(SELECT 1 FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id WHERE p.id=NEW.warehouse_id AND p.admin_id=NEW.admin_id AND r.role='warehouse' AND p.deleted_at IS NULL) THEN RAISE EXCEPTION 'Warehouse must belong to this business'; END IF;
 IF length(btrim(NEW.category))=0 OR NOT EXISTS(SELECT 1 FROM public.custom_fields f JOIN public.custom_field_options o ON o.custom_field_id=f.id WHERE f.admin_id=NEW.admin_id AND f.deleted_at IS NULL AND o.deleted_at IS NULL AND lower(o.value)=lower(btrim(NEW.category)) AND (f.standard_key='category' OR lower(f.name) LIKE '%category%') UNION ALL SELECT 1 FROM public.categories c WHERE c.admin_id=NEW.admin_id AND c.deleted_at IS NULL AND lower(c.name)=lower(btrim(NEW.category))) THEN RAISE EXCEPTION 'Select a category from this business'; END IF; RETURN NEW;
END IF;
IF NOT EXISTS(SELECT 1 FROM public.shops s WHERE s.id=NEW.shop_id AND s.admin_id=NEW.admin_id AND s.deleted_at IS NULL) THEN RAISE EXCEPTION 'Shop does not belong to this business'; END IF;
IF TG_OP='UPDATE' THEN IF NEW.admin_id IS DISTINCT FROM OLD.admin_id OR NEW.shop_id IS DISTINCT FROM OLD.shop_id THEN RAISE EXCEPTION 'Business and shop cannot be reassigned'; END IF; END IF;
IF auth.role()='service_role' OR auth.uid() IS NULL THEN RETURN NEW; END IF;
actor_role:=public.get_user_role_secure(auth.uid());
IF actor_role IS NULL THEN RAISE EXCEPTION 'Inactive account'; END IF;
IF TG_TABLE_NAME='goods_damaged_entries' THEN
 IF TG_OP='INSERT' AND (NOT public.can_operate_shop(NEW.admin_id,NEW.shop_id) OR NEW.employee_id IS DISTINCT FROM auth.uid()) THEN RAISE EXCEPTION 'Visit must use your assigned shop and identity'; END IF;
 IF TG_OP='UPDATE' AND NEW.employee_id IS DISTINCT FROM OLD.employee_id THEN RAISE EXCEPTION 'Reporter cannot be changed'; END IF;
ELSIF TG_TABLE_NAME='stock_requirements' THEN
 IF NEW.quantity<=0 OR NEW.quantity<>trunc(NEW.quantity) OR length(NEW.size)>200 OR length(COALESCE(NEW.category,''))>200 THEN RAISE EXCEPTION 'Invalid requirement values'; END IF;
 IF TG_OP='INSERT' AND (NEW.requested_by IS DISTINCT FROM auth.uid() OR NOT public.can_operate_shop(NEW.admin_id,NEW.shop_id)) THEN RAISE EXCEPTION 'Requirement must use your assigned shop'; END IF;
 IF TG_OP='UPDATE' AND (NEW.category IS DISTINCT FROM OLD.category OR NEW.requested_by IS DISTINCT FROM OLD.requested_by OR NEW.size IS DISTINCT FROM OLD.size OR NEW.quantity IS DISTINCT FROM OLD.quantity) THEN RAISE EXCEPTION 'Submitted requirement details cannot be reassigned'; END IF;
ELSIF TG_TABLE_NAME='follow_ups' THEN
 IF NEW.entry_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.goods_damaged_entries g WHERE g.id=NEW.entry_id AND g.admin_id=NEW.admin_id AND g.shop_id=NEW.shop_id) THEN RAISE EXCEPTION 'Follow-up entry must belong to this shop'; END IF;
 IF TG_OP='UPDATE' AND NEW.sent_by IS DISTINCT FROM OLD.sent_by THEN RAISE EXCEPTION 'Sender cannot be changed'; END IF;
END IF; RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.validate_operational_assignment() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER validate_visit_assignment BEFORE INSERT OR UPDATE ON public.goods_damaged_entries FOR EACH ROW EXECUTE FUNCTION public.validate_operational_assignment();
CREATE TRIGGER validate_stock_assignment BEFORE INSERT OR UPDATE ON public.stock_requirements FOR EACH ROW EXECUTE FUNCTION public.validate_operational_assignment();
CREATE TRIGGER validate_followup_assignment BEFORE INSERT OR UPDATE ON public.follow_ups FOR EACH ROW EXECUTE FUNCTION public.validate_operational_assignment();
CREATE TRIGGER validate_warehouse_assignment BEFORE INSERT OR UPDATE ON public.warehouse_category_routes FOR EACH ROW EXECUTE FUNCTION public.validate_operational_assignment();
CREATE OR REPLACE FUNCTION public.validate_requirement_transition() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN
IF auth.role()='service_role' THEN RETURN NEW; END IF;
IF NEW.status IS DISTINCT FROM OLD.status THEN
 IF NEW.status='requested' AND public.get_user_role_secure(auth.uid()) NOT IN ('admin','super_admin') THEN RAISE EXCEPTION 'Only admins can undo'; END IF;
 IF NEW.status IN ('packed','moved','rejected') AND NOT public.can_fulfil_category(OLD.admin_id,OLD.shop_id,OLD.category) THEN RAISE EXCEPTION 'Warehouse category/shop permission denied'; END IF;
 IF NEW.status='received' AND (OLD.status<>'moved' OR NOT public.can_operate_shop(OLD.admin_id,OLD.shop_id)) THEN RAISE EXCEPTION 'Only the receiving shop can confirm dispatched stock'; END IF;
 IF NEW.status<>'requested' AND OLD.status IN ('received','rejected') THEN RAISE EXCEPTION 'Requirement is closed'; END IF;
 IF NEW.status='packed' AND OLD.status<>'requested' THEN RAISE EXCEPTION 'Pack only requested stock'; END IF;
 IF NEW.status='moved' AND OLD.status<>'packed' THEN RAISE EXCEPTION 'Dispatch only packed stock'; END IF;
END IF; NEW.admin_id:=OLD.admin_id; NEW.requested_by:=OLD.requested_by; RETURN NEW; END $$;
CREATE POLICY requirement_custom_values ON public.gd_entry_custom_values FOR ALL TO authenticated USING (requirement_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.stock_requirements r WHERE r.id=requirement_id)) WITH CHECK (requirement_id IS NOT NULL AND gd_entry_id IS NULL AND EXISTS(SELECT 1 FROM public.stock_requirements r JOIN public.custom_fields f ON f.id=custom_field_id WHERE r.id=requirement_id AND r.admin_id=f.admin_id AND f.scope='requirement' AND f.deleted_at IS NULL));
CREATE OR REPLACE FUNCTION public.guard_custom_field_tenant() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE tenant uuid; field_tenant uuid; BEGIN
IF (NEW.gd_entry_id IS NULL)=(NEW.requirement_id IS NULL) THEN RAISE EXCEPTION 'Exactly one parent is required'; END IF;
IF NEW.gd_entry_id IS NOT NULL THEN SELECT admin_id INTO tenant FROM public.goods_damaged_entries WHERE id=NEW.gd_entry_id; ELSE SELECT admin_id INTO tenant FROM public.stock_requirements WHERE id=NEW.requirement_id; END IF;
SELECT admin_id INTO field_tenant FROM public.custom_fields WHERE id=NEW.custom_field_id AND deleted_at IS NULL;
IF tenant IS NULL OR field_tenant IS DISTINCT FROM tenant THEN RAISE EXCEPTION 'Custom field belongs to another business'; END IF;
IF NEW.custom_field_option_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.custom_field_options WHERE id=NEW.custom_field_option_id AND custom_field_id=NEW.custom_field_id AND deleted_at IS NULL) THEN RAISE EXCEPTION 'Invalid field option'; END IF; RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.guard_custom_field_tenant() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER a_guard_custom_field_tenant BEFORE INSERT OR UPDATE ON public.gd_entry_custom_values FOR EACH ROW EXECUTE FUNCTION public.guard_custom_field_tenant();
CREATE TABLE public.customer_conversations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), admin_id uuid NOT NULL, shop_id uuid NOT NULL REFERENCES public.shops(id), phone text NOT NULL, customer_name text, opted_in boolean NOT NULL DEFAULT false, opted_out_at timestamptz, last_customer_message_at timestamptz, deleted_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(admin_id,shop_id,phone));
GRANT SELECT,INSERT,UPDATE ON public.customer_conversations TO authenticated; GRANT ALL ON public.customer_conversations TO service_role;
ALTER TABLE public.customer_conversations ENABLE ROW LEVEL SECURITY;
CREATE POLICY conversations_access ON public.customer_conversations FOR SELECT TO authenticated USING (deleted_at IS NULL AND public.can_operate_shop(admin_id,shop_id));
CREATE POLICY conversations_create ON public.customer_conversations FOR INSERT TO authenticated WITH CHECK (public.can_operate_shop(admin_id,shop_id));
CREATE POLICY conversations_update ON public.customer_conversations FOR UPDATE TO authenticated USING (public.can_operate_shop(admin_id,shop_id)) WITH CHECK (public.can_operate_shop(admin_id,shop_id));
CREATE TRIGGER conversations_updated BEFORE UPDATE ON public.customer_conversations FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TABLE public.customer_messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), conversation_id uuid NOT NULL REFERENCES public.customer_conversations(id), admin_id uuid NOT NULL, shop_id uuid NOT NULL REFERENCES public.shops(id), direction text NOT NULL, body text NOT NULL, sender_id uuid, provider_message_id text UNIQUE, delivery_status text NOT NULL DEFAULT 'draft', template_name text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.customer_messages TO authenticated; GRANT ALL ON public.customer_messages TO service_role;
ALTER TABLE public.customer_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY customer_messages_read ON public.customer_messages FOR SELECT TO authenticated USING (public.can_operate_shop(admin_id,shop_id) AND EXISTS(SELECT 1 FROM public.customer_conversations c WHERE c.id=conversation_id AND c.admin_id=customer_messages.admin_id AND c.shop_id=customer_messages.shop_id));
CREATE TRIGGER customer_messages_updated BEFORE UPDATE ON public.customer_messages FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TABLE public.product_arrival_candidates (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), admin_id uuid NOT NULL, shop_id uuid NOT NULL REFERENCES public.shops(id), requirement_id uuid NOT NULL REFERENCES public.stock_requirements(id), entry_id uuid NOT NULL REFERENCES public.goods_damaged_entries(id), status text NOT NULL DEFAULT 'review', reviewed_by uuid, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(requirement_id,entry_id));
GRANT SELECT,UPDATE ON public.product_arrival_candidates TO authenticated; GRANT ALL ON public.product_arrival_candidates TO service_role;
ALTER TABLE public.product_arrival_candidates ENABLE ROW LEVEL SECURITY;
CREATE POLICY arrivals_read ON public.product_arrival_candidates FOR SELECT TO authenticated USING (public.can_operate_shop(admin_id,shop_id));
CREATE POLICY arrivals_review ON public.product_arrival_candidates FOR UPDATE TO authenticated USING (public.can_operate_shop(admin_id,shop_id)) WITH CHECK (public.can_operate_shop(admin_id,shop_id));
CREATE TRIGGER arrivals_updated BEFORE UPDATE ON public.product_arrival_candidates FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE OR REPLACE FUNCTION public.queue_product_arrival_candidates() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN
IF NEW.status='received' AND OLD.status IS DISTINCT FROM NEW.status THEN
 INSERT INTO public.product_arrival_candidates(admin_id,shop_id,requirement_id,entry_id)
 SELECT NEW.admin_id,NEW.shop_id,NEW.id,g.id FROM public.goods_damaged_entries g
 WHERE g.admin_id=NEW.admin_id AND g.shop_id=NEW.shop_id AND NEW.category IS NOT NULL
 AND EXISTS(SELECT 1 FROM public.gd_entry_custom_values v JOIN public.custom_fields f ON f.id=v.custom_field_id LEFT JOIN public.custom_field_options o ON o.id=v.custom_field_option_id WHERE v.gd_entry_id=g.id AND f.admin_id=NEW.admin_id AND (f.standard_key='category' OR lower(f.name) LIKE '%category%') AND lower(btrim(COALESCE(o.value,v.value)))=lower(btrim(NEW.category)))
 AND EXISTS(SELECT 1 FROM public.gd_entry_custom_values v JOIN public.custom_fields f ON f.id=v.custom_field_id LEFT JOIN public.custom_field_options o ON o.id=v.custom_field_option_id WHERE v.gd_entry_id=g.id AND (f.standard_key='size' OR lower(f.name)='size') AND lower(btrim(COALESCE(o.value,v.value)))=lower(btrim(NEW.size)))
 AND NOT EXISTS(SELECT 1 FROM public.follow_ups u WHERE u.entry_id=g.id AND u.outcome='converted') ON CONFLICT DO NOTHING;
END IF; RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.queue_product_arrival_candidates() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER queue_product_arrivals AFTER UPDATE OF status ON public.stock_requirements FOR EACH ROW EXECUTE FUNCTION public.queue_product_arrival_candidates();
CREATE OR REPLACE FUNCTION public.inspect_staff_permissions(_user_id uuid,_shop_id uuid,_category text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public AS $$ DECLARE p public.profiles; r text; own_shop boolean; fulfil boolean; active boolean; BEGIN
IF public.get_user_role_secure(auth.uid()) NOT IN ('admin','super_admin') OR public.get_user_role_secure(auth.uid()) IS NULL THEN RAISE EXCEPTION 'Admin access required'; END IF;
SELECT * INTO p FROM public.profiles WHERE id=_user_id AND (id=public.get_user_admin_id_secure(auth.uid()) OR admin_id=public.get_user_admin_id_secure(auth.uid())); IF NOT FOUND THEN RAISE EXCEPTION 'Staff is outside your business'; END IF;
SELECT role INTO r FROM public.user_roles WHERE user_id=p.id;
active:=p.status='active' AND p.deleted_at IS NULL AND EXISTS(SELECT 1 FROM public.profiles a WHERE a.id=public.get_user_admin_id_secure(auth.uid()) AND a.status='active' AND a.deleted_at IS NULL);
own_shop:=active AND EXISTS(SELECT 1 FROM public.shops s WHERE s.id=_shop_id AND s.admin_id=public.get_user_admin_id_secure(auth.uid()) AND s.deleted_at IS NULL) AND (r IN ('admin','super_admin') OR (r IN ('user','manager') AND p.shop_id=_shop_id));
fulfil:=active AND (r IN ('admin','super_admin') OR (r='warehouse' AND (p.warehouse_all_shops OR _shop_id=ANY(p.warehouse_shop_ids)) AND EXISTS(SELECT 1 FROM public.warehouse_category_routes w WHERE w.warehouse_id=p.id AND w.admin_id=p.admin_id AND lower(btrim(w.category))=lower(btrim(_category)))));
RETURN jsonb_build_object('role',r,'active',active,'log_visit',COALESCE(own_shop,false),'raise_requirement',COALESCE(own_shop,false),'view_shop_visits',COALESCE(own_shop,false),'view_requirements',COALESCE(own_shop OR fulfil,false),'pack_dispatch_reject',COALESCE(fulfil,false),'confirm_receipt',COALESCE(own_shop,false),'customer_followups',COALESCE(own_shop,false),'manage_team',active AND r IN ('admin','super_admin'),'undo_requirement',active AND r IN ('admin','super_admin')); END $$;
REVOKE ALL ON FUNCTION public.inspect_staff_permissions(uuid,uuid,text) FROM PUBLIC,anon; GRANT EXECUTE ON FUNCTION public.inspect_staff_permissions(uuid,uuid,text) TO authenticated;
ALTER PUBLICATION supabase_realtime ADD TABLE public.customer_conversations,public.customer_messages,public.product_arrival_candidates;