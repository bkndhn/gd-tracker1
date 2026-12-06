ALTER FUNCTION public.can_operate_shop(uuid,uuid) SECURITY INVOKER;
ALTER FUNCTION public.can_fulfil_category(uuid,uuid,text) SECURITY INVOKER;
ALTER FUNCTION public.inspect_staff_permissions(uuid,uuid,text) SECURITY INVOKER;
ALTER POLICY user_roles_read ON public.user_roles USING (user_id=auth.uid() OR public.is_super_admin(auth.uid()) OR (public.get_user_role_secure(auth.uid())='admin' AND EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=user_roles.user_id AND (p.admin_id=auth.uid() OR p.id=auth.uid()))));
DO $$ DECLARE definition text; BEGIN SELECT pg_get_functiondef('public.prevent_profile_privilege_escalation()'::regprocedure) INTO definition; definition:=replace(definition,'BEGIN'||chr(10)||'  caller_role :=','BEGIN'||chr(10)||'  IF auth.role() = ''service_role'' THEN RETURN NEW; END IF;'||chr(10)||'  caller_role :='); EXECUTE definition; END $$;
CREATE OR REPLACE FUNCTION public.guard_profile_assignments() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE tenant uuid; BEGIN
 tenant:=CASE WHEN NEW.role IN ('admin','super_admin') THEN NEW.id ELSE NEW.admin_id END;
 IF NEW.shop_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.shops s WHERE s.id=NEW.shop_id AND s.admin_id=tenant AND s.deleted_at IS NULL) THEN RAISE EXCEPTION 'Assigned shop must belong to this business'; END IF;
 IF NEW.default_category_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.categories c WHERE c.id=NEW.default_category_id AND c.admin_id=tenant AND c.deleted_at IS NULL) THEN RAISE EXCEPTION 'Default category must belong to this business'; END IF;
 IF NEW.default_size_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.sizes s WHERE s.id=NEW.default_size_id AND s.admin_id=tenant AND s.deleted_at IS NULL) THEN RAISE EXCEPTION 'Default size must belong to this business'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(NEW.warehouse_shop_ids) x WHERE NOT EXISTS(SELECT 1 FROM public.shops s WHERE s.id=x AND s.admin_id=tenant AND s.deleted_at IS NULL)) THEN RAISE EXCEPTION 'Warehouse shops must belong to this business'; END IF;
 IF TG_OP='UPDATE' AND auth.role() IS DISTINCT FROM 'service_role' AND public.get_user_role_secure(auth.uid()) NOT IN ('admin','super_admin') AND (NEW.default_category_id IS DISTINCT FROM OLD.default_category_id OR NEW.default_size_id IS DISTINCT FROM OLD.default_size_id) THEN RAISE EXCEPTION 'Only admins can set assignment defaults'; END IF;
 RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.guard_profile_assignments() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER guard_profile_assignments BEFORE INSERT OR UPDATE OF shop_id,admin_id,default_category_id,default_size_id,warehouse_shop_ids ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.guard_profile_assignments();
CREATE OR REPLACE FUNCTION public.validate_gd_entry_custom_value() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE f record; opt_field uuid; BEGIN
SELECT id,name,field_type,is_mandatory INTO f FROM public.custom_fields WHERE id=NEW.custom_field_id AND deleted_at IS NULL;
IF NOT FOUND THEN RAISE EXCEPTION 'Unknown or deleted custom field'; END IF;
IF f.field_type IN ('dropdown','radio') THEN
 IF NEW.requirement_id IS NOT NULL AND NEW.custom_field_option_id IS NULL THEN
  IF f.is_mandatory AND (NEW.value IS NULL OR btrim(NEW.value)='') THEN RAISE EXCEPTION '% requires a selection',f.name; END IF;
  IF length(COALESCE(NEW.value,''))>2000 THEN RAISE EXCEPTION 'Value is too long'; END IF; RETURN NEW;
 END IF;
 IF NEW.custom_field_option_id IS NULL THEN IF f.is_mandatory THEN RAISE EXCEPTION '% requires a selection',f.name; END IF;
 ELSE SELECT custom_field_id INTO opt_field FROM public.custom_field_options WHERE id=NEW.custom_field_option_id AND deleted_at IS NULL; IF opt_field IS DISTINCT FROM NEW.custom_field_id THEN RAISE EXCEPTION 'Invalid option'; END IF; END IF; RETURN NEW;
END IF;
IF NEW.value IS NULL OR btrim(NEW.value)='' THEN IF f.is_mandatory THEN RAISE EXCEPTION '% is required',f.name; END IF; RETURN NEW; END IF;
IF length(NEW.value)>2000 THEN RAISE EXCEPTION 'Value is too long'; END IF;
IF f.field_type='number' AND NEW.value !~ '^-?[0-9]+(\.[0-9]+)?$' THEN RAISE EXCEPTION 'Invalid number'; END IF;
IF f.field_type='date' THEN PERFORM NEW.value::date; END IF;
NEW.value:=btrim(NEW.value); RETURN NEW; END $$;
CREATE INDEX warehouse_routes_staff_idx ON public.warehouse_category_routes(warehouse_id);
CREATE INDEX customer_conversations_shop_idx ON public.customer_conversations(shop_id);
CREATE INDEX customer_messages_thread_idx ON public.customer_messages(conversation_id,created_at);
CREATE INDEX customer_messages_shop_idx ON public.customer_messages(shop_id);
CREATE INDEX arrival_candidates_entry_idx ON public.product_arrival_candidates(entry_id);
CREATE INDEX arrival_candidates_shop_idx ON public.product_arrival_candidates(shop_id);