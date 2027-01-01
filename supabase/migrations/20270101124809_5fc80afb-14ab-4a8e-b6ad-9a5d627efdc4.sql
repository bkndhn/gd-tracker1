-- 1. custom_fields: admins no longer read soft-deleted rows
DROP POLICY IF EXISTS custom_fields_all ON public.custom_fields;
CREATE POLICY custom_fields_admin_select ON public.custom_fields FOR SELECT TO authenticated
USING (is_super_admin(auth.uid()) OR (get_user_role_secure(auth.uid()) = 'admin' AND admin_id = get_user_admin_id_secure(auth.uid()) AND deleted_at IS NULL));
CREATE POLICY custom_fields_admin_insert ON public.custom_fields FOR INSERT TO authenticated
WITH CHECK (is_super_admin(auth.uid()) OR (get_user_role_secure(auth.uid()) = 'admin' AND admin_id = get_user_admin_id_secure(auth.uid())));
CREATE POLICY custom_fields_admin_update ON public.custom_fields FOR UPDATE TO authenticated
USING (is_super_admin(auth.uid()) OR (get_user_role_secure(auth.uid()) = 'admin' AND admin_id = get_user_admin_id_secure(auth.uid()) AND deleted_at IS NULL))
WITH CHECK (is_super_admin(auth.uid()) OR (get_user_role_secure(auth.uid()) = 'admin' AND admin_id = get_user_admin_id_secure(auth.uid())));
CREATE POLICY custom_fields_admin_delete ON public.custom_fields FOR DELETE TO authenticated
USING (is_super_admin(auth.uid()) OR (get_user_role_secure(auth.uid()) = 'admin' AND admin_id = get_user_admin_id_secure(auth.uid())));

-- 2. custom_field_options
DROP POLICY IF EXISTS custom_field_options_all ON public.custom_field_options;
CREATE POLICY custom_field_options_admin_select ON public.custom_field_options FOR SELECT TO authenticated
USING (is_super_admin(auth.uid()) OR (get_user_role_secure(auth.uid()) = 'admin' AND deleted_at IS NULL AND EXISTS (
  SELECT 1 FROM public.custom_fields cf WHERE cf.id = custom_field_options.custom_field_id AND cf.admin_id = get_user_admin_id_secure(auth.uid()) AND cf.deleted_at IS NULL)));
CREATE POLICY custom_field_options_admin_insert ON public.custom_field_options FOR INSERT TO authenticated
WITH CHECK (is_super_admin(auth.uid()) OR (get_user_role_secure(auth.uid()) = 'admin' AND EXISTS (
  SELECT 1 FROM public.custom_fields cf WHERE cf.id = custom_field_options.custom_field_id AND cf.admin_id = get_user_admin_id_secure(auth.uid()) AND cf.deleted_at IS NULL)));
CREATE POLICY custom_field_options_admin_update ON public.custom_field_options FOR UPDATE TO authenticated
USING (is_super_admin(auth.uid()) OR (get_user_role_secure(auth.uid()) = 'admin' AND deleted_at IS NULL AND EXISTS (
  SELECT 1 FROM public.custom_fields cf WHERE cf.id = custom_field_options.custom_field_id AND cf.admin_id = get_user_admin_id_secure(auth.uid()) AND cf.deleted_at IS NULL)))
WITH CHECK (is_super_admin(auth.uid()) OR (get_user_role_secure(auth.uid()) = 'admin' AND EXISTS (
  SELECT 1 FROM public.custom_fields cf WHERE cf.id = custom_field_options.custom_field_id AND cf.admin_id = get_user_admin_id_secure(auth.uid()) AND cf.deleted_at IS NULL)));
CREATE POLICY custom_field_options_admin_delete ON public.custom_field_options FOR DELETE TO authenticated
USING (is_super_admin(auth.uid()) OR (get_user_role_secure(auth.uid()) = 'admin' AND EXISTS (
  SELECT 1 FROM public.custom_fields cf WHERE cf.id = custom_field_options.custom_field_id AND cf.admin_id = get_user_admin_id_secure(auth.uid()) AND cf.deleted_at IS NULL)));

-- 3. scheduled_email_reports
DROP POLICY IF EXISTS scheduled_email_reports_admin_all ON public.scheduled_email_reports;
CREATE POLICY scheduled_email_reports_admin_select ON public.scheduled_email_reports FOR SELECT TO authenticated
USING (is_super_admin(auth.uid()) OR (deleted_at IS NULL AND admin_id = get_user_admin_id_secure(auth.uid()) AND get_user_role_secure(auth.uid()) = 'admin'));
CREATE POLICY scheduled_email_reports_admin_insert ON public.scheduled_email_reports FOR INSERT TO authenticated
WITH CHECK (is_super_admin(auth.uid()) OR (admin_id = get_user_admin_id_secure(auth.uid()) AND get_user_role_secure(auth.uid()) = 'admin'));
CREATE POLICY scheduled_email_reports_admin_update ON public.scheduled_email_reports FOR UPDATE TO authenticated
USING (is_super_admin(auth.uid()) OR (deleted_at IS NULL AND admin_id = get_user_admin_id_secure(auth.uid()) AND get_user_role_secure(auth.uid()) = 'admin'))
WITH CHECK (is_super_admin(auth.uid()) OR (admin_id = get_user_admin_id_secure(auth.uid()) AND get_user_role_secure(auth.uid()) = 'admin'));
CREATE POLICY scheduled_email_reports_admin_delete ON public.scheduled_email_reports FOR DELETE TO authenticated
USING (is_super_admin(auth.uid()) OR (admin_id = get_user_admin_id_secure(auth.uid()) AND get_user_role_secure(auth.uid()) = 'admin'));

-- 4. saved_views: nobody reads deleted views
DROP POLICY IF EXISTS saved_views_select ON public.saved_views;
CREATE POLICY saved_views_select ON public.saved_views FOR SELECT TO authenticated
USING (deleted_at IS NULL AND (is_super_admin(auth.uid()) OR owner_id = auth.uid() OR (admin_id = get_user_admin_id_secure(auth.uid()) AND (
  scope = 'tenant'
  OR (scope = 'shop' AND shop_id IS NOT NULL AND shop_id = get_user_shop_id_secure(auth.uid()))
  OR (scope = 'shop' AND get_user_role_secure(auth.uid()) = ANY (ARRAY['admin','super_admin']))))));

-- 5. Visit answers for deleted fields are hidden from everyone
ALTER POLICY gd_custom_values_all ON public.gd_entry_custom_values
USING (
  (is_super_admin((SELECT auth.uid())) OR EXISTS (
    SELECT 1 FROM public.goods_damaged_entries gde
    WHERE gde.id = gd_entry_custom_values.gd_entry_id AND (
      (gde.employee_id = (SELECT auth.uid()) AND can_operate_shop(gde.admin_id, gde.shop_id))
      OR (get_user_role_secure((SELECT auth.uid())) = ANY (ARRAY['admin','super_admin','manager'])
          AND gde.admin_id = get_user_admin_id_secure((SELECT auth.uid()))
          AND (get_user_role_secure((SELECT auth.uid())) = ANY (ARRAY['admin','super_admin'])
               OR (gde.shop_id IS NOT NULL AND gde.shop_id = get_user_shop_id_secure((SELECT auth.uid()))))))))
  AND EXISTS (
    SELECT 1 FROM public.custom_fields f
    WHERE f.id = gd_entry_custom_values.custom_field_id AND f.deleted_at IS NULL
      AND (get_user_role_secure((SELECT auth.uid())) = ANY (ARRAY['admin','super_admin'])
           OR (f.is_visible IS TRUE AND (get_user_role_secure((SELECT auth.uid())) = 'manager' OR f.field_type <> 'phone'))))
);

-- 6. One checked action for removing (soft-deleting) records
CREATE OR REPLACE FUNCTION private.soft_delete_record(_kind text, _id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE uid uuid := auth.uid(); r text; tenant uuid; n integer := 0;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'Sign-in required'; END IF;
  IF private.password_change_pending() THEN RAISE EXCEPTION 'Password change required'; END IF;
  r := public.get_user_role_secure(uid);
  tenant := public.get_user_admin_id_secure(uid);
  IF r IS NULL THEN RAISE EXCEPTION 'Active account required'; END IF;

  IF _kind = 'saved_view' THEN
    UPDATE public.saved_views SET deleted_at = now()
     WHERE id = _id AND deleted_at IS NULL
       AND (owner_id = uid OR (r IN ('admin','super_admin') AND admin_id = tenant));
  ELSIF r NOT IN ('admin','super_admin') THEN
    RAISE EXCEPTION 'Only admins can remove this';
  ELSIF _kind = 'custom_field' THEN
    UPDATE public.custom_fields SET deleted_at = now()
     WHERE id = _id AND deleted_at IS NULL AND (r = 'super_admin' OR admin_id = tenant);
  ELSIF _kind = 'custom_field_option' THEN
    UPDATE public.custom_field_options o SET deleted_at = now()
     WHERE o.id = _id AND o.deleted_at IS NULL AND EXISTS (
       SELECT 1 FROM public.custom_fields cf WHERE cf.id = o.custom_field_id AND cf.deleted_at IS NULL
         AND (r = 'super_admin' OR cf.admin_id = tenant));
  ELSIF _kind = 'scheduled_report' THEN
    UPDATE public.scheduled_email_reports SET deleted_at = now()
     WHERE id = _id AND deleted_at IS NULL AND (r = 'super_admin' OR admin_id = tenant);
  ELSE
    RAISE EXCEPTION 'Unknown record type';
  END IF;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n > 0;
END $$;
REVOKE ALL ON FUNCTION private.soft_delete_record(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.soft_delete_record(text, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.soft_delete_record(_kind text, _id uuid)
RETURNS boolean LANGUAGE sql SET search_path TO '' AS $$ SELECT private.soft_delete_record(_kind, _id) $$;
REVOKE ALL ON FUNCTION public.soft_delete_record(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.soft_delete_record(text, uuid) TO authenticated;

-- 7. Dispatched stock cannot be rejected by the warehouse
CREATE OR REPLACE FUNCTION public.validate_requirement_transition()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$ BEGIN
IF auth.role()='service_role' THEN RETURN NEW; END IF;
IF NEW.status IS DISTINCT FROM OLD.status THEN
 IF NEW.status='requested' AND public.get_user_role_secure(auth.uid()) NOT IN ('admin','super_admin') THEN RAISE EXCEPTION 'Only admins can undo'; END IF;
 IF NEW.status IN ('packed','moved','rejected') AND NOT public.can_fulfil_category(OLD.admin_id,OLD.shop_id,OLD.category) THEN RAISE EXCEPTION 'Warehouse category/shop permission denied'; END IF;
 IF NEW.status='received' AND (OLD.status<>'moved' OR NOT public.can_operate_shop(OLD.admin_id,OLD.shop_id)) THEN RAISE EXCEPTION 'Only the receiving shop can confirm dispatched stock'; END IF;
 IF NEW.status<>'requested' AND OLD.status IN ('received','rejected') THEN RAISE EXCEPTION 'Requirement is closed'; END IF;
 IF NEW.status='rejected' AND OLD.status NOT IN ('requested','packed') THEN RAISE EXCEPTION 'Dispatched stock cannot be rejected; the receiving shop confirms it'; END IF;
 IF NEW.status='packed' AND OLD.status<>'requested' THEN RAISE EXCEPTION 'Pack only requested stock'; END IF;
 IF NEW.status='moved' AND OLD.status<>'packed' THEN RAISE EXCEPTION 'Dispatch only packed stock'; END IF;
END IF; NEW.admin_id:=OLD.admin_id; NEW.requested_by:=OLD.requested_by; RETURN NEW; END $function$;

-- 8. Opt-out is recorded only from the customer's own message
CREATE OR REPLACE FUNCTION public.guard_customer_record()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$ BEGIN
IF TG_OP='UPDATE' AND (NEW.admin_id IS DISTINCT FROM OLD.admin_id OR NEW.shop_id IS DISTINCT FROM OLD.shop_id) THEN RAISE EXCEPTION 'Record ownership is immutable'; END IF;
IF NOT EXISTS(SELECT 1 FROM public.shops s WHERE s.id=NEW.shop_id AND s.admin_id=NEW.admin_id AND s.deleted_at IS NULL) THEN RAISE EXCEPTION 'Wrong business shop'; END IF;
IF TG_TABLE_NAME='customer_conversations' THEN
 IF NEW.phone !~ '^[1-9][0-9]{9,14}$' OR length(COALESCE(NEW.customer_name,''))>200 THEN RAISE EXCEPTION 'Invalid customer details'; END IF;
 IF TG_OP='UPDATE' AND NEW.phone IS DISTINCT FROM OLD.phone THEN RAISE EXCEPTION 'Conversation recipient cannot be changed'; END IF;
 IF auth.role() IS DISTINCT FROM 'service_role' THEN
  IF TG_OP='INSERT' THEN NEW.opted_out_at:=NULL; NEW.last_customer_message_at:=NULL;
  ELSE
   IF NEW.opted_out_at IS NOT NULL AND NEW.opted_out_at IS DISTINCT FROM OLD.opted_out_at THEN NEW.opted_out_at:=OLD.opted_out_at; END IF;
   NEW.last_customer_message_at:=OLD.last_customer_message_at;
  END IF;
 END IF;
 IF auth.uid() IS NOT NULL AND (TG_OP='INSERT' OR NEW.opted_in IS DISTINCT FROM OLD.opted_in) THEN NEW.consent_recorded_by:=auth.uid(); NEW.consent_recorded_at:=now(); END IF;
ELSIF TG_TABLE_NAME='customer_messages' THEN
 IF NOT EXISTS(SELECT 1 FROM public.customer_conversations c WHERE c.id=NEW.conversation_id AND c.admin_id=NEW.admin_id AND c.shop_id=NEW.shop_id AND c.deleted_at IS NULL) THEN RAISE EXCEPTION 'Wrong conversation'; END IF;
 IF auth.role() IS DISTINCT FROM 'service_role' AND (NEW.direction<>'outbound' OR NEW.delivery_status<>'draft' OR NEW.provider_message_id IS NOT NULL OR NEW.sender_id IS DISTINCT FROM auth.uid()) THEN RAISE EXCEPTION 'Only own outbound drafts allowed'; END IF;
ELSIF TG_TABLE_NAME='product_arrival_candidates' THEN
 IF TG_OP='UPDATE' AND (NEW.requirement_id IS DISTINCT FROM OLD.requirement_id OR NEW.entry_id IS DISTINCT FROM OLD.entry_id) THEN RAISE EXCEPTION 'Arrival matches cannot be reassigned'; END IF;
 IF auth.role() IS DISTINCT FROM 'service_role' AND NEW.status NOT IN ('review','dismissed') THEN RAISE EXCEPTION 'Only review/dismiss is available before sending'; END IF;
 IF auth.uid() IS NOT NULL THEN NEW.reviewed_by:=auth.uid(); END IF;
END IF; RETURN NEW; END $function$;

-- 9. Account creation date cannot be rewritten
CREATE OR REPLACE FUNCTION public.pin_profile_dates()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF COALESCE(auth.role(),'') <> 'service_role' AND auth.uid() IS NOT NULL THEN NEW.created_at := OLD.created_at; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS pin_profile_dates_trg ON public.profiles;
CREATE TRIGGER pin_profile_dates_trg BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.pin_profile_dates();