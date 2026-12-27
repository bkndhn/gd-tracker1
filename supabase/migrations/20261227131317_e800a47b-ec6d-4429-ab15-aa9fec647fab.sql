CREATE SCHEMA IF NOT EXISTS private;

-- ============ 1. Server-owned timestamps / attribution ============
CREATE OR REPLACE FUNCTION public.pin_protected_columns()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE o jsonb; col text;
BEGIN
  IF auth.uid() IS NULL OR COALESCE(auth.role(),'') = 'service_role' THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN NEW.created_at := now(); RETURN NEW; END IF;
  NEW.created_at := OLD.created_at;
  IF TG_NARGS > 0 THEN
    o := to_jsonb(OLD);
    FOR i IN 0..TG_NARGS-1 LOOP
      col := TG_ARGV[i];
      NEW := jsonb_populate_record(NEW, jsonb_build_object(col, o->col));
    END LOOP;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.pin_protected_columns() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS pin_protected_columns_trg ON public.team_messages;
CREATE TRIGGER pin_protected_columns_trg BEFORE INSERT OR UPDATE ON public.team_messages FOR EACH ROW EXECUTE FUNCTION public.pin_protected_columns();
DROP TRIGGER IF EXISTS pin_protected_columns_trg ON public.goods_damaged_entries;
CREATE TRIGGER pin_protected_columns_trg BEFORE INSERT OR UPDATE ON public.goods_damaged_entries FOR EACH ROW EXECUTE FUNCTION public.pin_protected_columns();
DROP TRIGGER IF EXISTS pin_protected_columns_trg ON public.stock_requirements;
CREATE TRIGGER pin_protected_columns_trg BEFORE INSERT OR UPDATE ON public.stock_requirements FOR EACH ROW EXECUTE FUNCTION public.pin_protected_columns();
DROP TRIGGER IF EXISTS pin_protected_columns_trg ON public.customer_messages;
CREATE TRIGGER pin_protected_columns_trg BEFORE INSERT OR UPDATE ON public.customer_messages FOR EACH ROW EXECUTE FUNCTION public.pin_protected_columns();
DROP TRIGGER IF EXISTS pin_protected_columns_trg ON public.visit_replies;
CREATE TRIGGER pin_protected_columns_trg BEFORE INSERT OR UPDATE ON public.visit_replies FOR EACH ROW EXECUTE FUNCTION public.pin_protected_columns();
DROP TRIGGER IF EXISTS pin_protected_columns_trg ON public.entry_evidence;
CREATE TRIGGER pin_protected_columns_trg BEFORE INSERT OR UPDATE ON public.entry_evidence FOR EACH ROW EXECUTE FUNCTION public.pin_protected_columns('uploaded_by');
DROP TRIGGER IF EXISTS pin_protected_columns_trg ON public.saved_views;
CREATE TRIGGER pin_protected_columns_trg BEFORE INSERT OR UPDATE ON public.saved_views FOR EACH ROW EXECUTE FUNCTION public.pin_protected_columns('owner_id');

-- Scheduled reports: only the system records when a report was last sent
CREATE OR REPLACE FUNCTION public.guard_scheduled_report_state()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL OR COALESCE(auth.role(),'') = 'service_role' THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN NEW.last_sent_at := NULL; NEW.created_at := now();
  ELSE NEW.last_sent_at := OLD.last_sent_at; NEW.created_at := OLD.created_at; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_scheduled_report_state() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS guard_scheduled_report_state_trg ON public.scheduled_email_reports;
CREATE TRIGGER guard_scheduled_report_state_trg BEFORE INSERT OR UPDATE ON public.scheduled_email_reports FOR EACH ROW EXECUTE FUNCTION public.guard_scheduled_report_state();

-- Follow-ups: sender name / sent time are server-owned, outcome values validated
CREATE OR REPLACE FUNCTION public.guard_follow_up_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE actor_name text;
BEGIN
  IF auth.uid() IS NULL OR COALESCE(auth.role(),'') = 'service_role' THEN RETURN NEW; END IF;
  IF NEW.outcome NOT IN ('pending','no_reply','replied','converted','lost') THEN RAISE EXCEPTION 'Invalid follow-up outcome'; END IF;
  IF NEW.recovered_amount IS NULL OR NEW.recovered_amount < 0 OR NEW.recovered_amount > 100000000 THEN RAISE EXCEPTION 'Invalid recovered amount'; END IF;
  IF NEW.outcome <> 'converted' THEN NEW.recovered_amount := 0; END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT COALESCE(NULLIF(name,''), email) INTO actor_name FROM public.profiles WHERE id = auth.uid();
    NEW.sent_by_name := COALESCE(actor_name, NEW.sent_by_name);
    NEW.sent_at := now(); NEW.created_at := now();
  ELSE
    NEW.sent_by_name := OLD.sent_by_name; NEW.sent_at := OLD.sent_at; NEW.created_at := OLD.created_at;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_follow_up_fields() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS guard_follow_up_fields_trg ON public.follow_ups;
CREATE TRIGGER guard_follow_up_fields_trg BEFORE INSERT OR UPDATE ON public.follow_ups FOR EACH ROW EXECUTE FUNCTION public.guard_follow_up_fields();

-- Consent audit fields change only together with the consent itself
CREATE OR REPLACE FUNCTION public.pin_consent_audit()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL OR COALESCE(auth.role(),'') = 'service_role' THEN RETURN NEW; END IF;
  NEW.created_at := OLD.created_at;
  IF NEW.opted_in IS NOT DISTINCT FROM OLD.opted_in THEN
    NEW.consent_recorded_by := OLD.consent_recorded_by;
    NEW.consent_recorded_at := OLD.consent_recorded_at;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.pin_consent_audit() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS a_pin_consent_audit ON public.customer_conversations;
CREATE TRIGGER a_pin_consent_audit BEFORE UPDATE ON public.customer_conversations FOR EACH ROW EXECUTE FUNCTION public.pin_consent_audit();

-- ============ 2. Feature switches enforced on the server ============
CREATE OR REPLACE FUNCTION public.tenant_feature_enabled(_admin_id uuid, _feature text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.is_super_admin(auth.uid()) OR (
    _admin_id = public.get_user_admin_id_secure(auth.uid())
    AND COALESCE((SELECT CASE _feature WHEN 'requirements' THEN p.requirements_enabled WHEN 'custom_fields' THEN p.custom_fields_enabled END
                  FROM public.profiles p WHERE p.id = _admin_id), false))
$$;
REVOKE ALL ON FUNCTION public.tenant_feature_enabled(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.tenant_feature_enabled(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.guard_requirement_insert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE actor_name text;
BEGIN
  IF auth.uid() IS NULL OR COALESCE(auth.role(),'') = 'service_role' THEN RETURN NEW; END IF;
  IF NOT public.tenant_feature_enabled(NEW.admin_id, 'requirements') THEN RAISE EXCEPTION 'Stock requests are not enabled for this account'; END IF;
  NEW.status := 'requested';
  NEW.packed_by := NULL; NEW.packed_by_name := NULL; NEW.packed_at := NULL; NEW.packed_qty := NULL; NEW.packed_note := NULL;
  NEW.moved_by := NULL; NEW.moved_by_name := NULL; NEW.moved_at := NULL; NEW.moved_note := NULL;
  NEW.received_by := NULL; NEW.received_by_name := NULL; NEW.received_at := NULL;
  NEW.rejected_by := NULL; NEW.rejected_by_name := NULL; NEW.rejected_at := NULL; NEW.reject_reason := NULL;
  NEW.availability_status := NULL; NEW.availability_note := NULL; NEW.availability_by := NULL; NEW.availability_by_name := NULL; NEW.availability_at := NULL;
  NEW.receipt_condition := NULL; NEW.receipt_note := NULL; NEW.receipt_note_by := NULL; NEW.receipt_note_by_name := NULL; NEW.receipt_note_at := NULL;
  SELECT NULLIF(name,'') INTO actor_name FROM public.profiles WHERE id = auth.uid();
  NEW.requested_by_name := COALESCE(actor_name, NEW.requested_by_name);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_requirement_insert() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS guard_requirement_insert_trg ON public.stock_requirements;
CREATE TRIGGER guard_requirement_insert_trg BEFORE INSERT ON public.stock_requirements FOR EACH ROW EXECUTE FUNCTION public.guard_requirement_insert();

DROP POLICY IF EXISTS requirements_select ON public.stock_requirements;
CREATE POLICY requirements_select ON public.stock_requirements FOR SELECT TO authenticated
  USING (public.tenant_feature_enabled(admin_id, 'requirements') AND (public.can_operate_shop(admin_id, shop_id) OR public.can_fulfil_category(admin_id, shop_id, category)));
DROP POLICY IF EXISTS requirements_insert ON public.stock_requirements;
CREATE POLICY requirements_insert ON public.stock_requirements FOR INSERT TO authenticated
  WITH CHECK (requested_by = auth.uid() AND admin_id = public.get_user_admin_id_secure(auth.uid()) AND public.can_operate_shop(admin_id, shop_id) AND public.tenant_feature_enabled(admin_id, 'requirements'));
DROP POLICY IF EXISTS requirements_update ON public.stock_requirements;
CREATE POLICY requirements_update ON public.stock_requirements FOR UPDATE TO authenticated
  USING (public.tenant_feature_enabled(admin_id, 'requirements') AND (public.can_operate_shop(admin_id, shop_id) OR public.can_fulfil_category(admin_id, shop_id, category)))
  WITH CHECK (public.tenant_feature_enabled(admin_id, 'requirements') AND (public.can_operate_shop(admin_id, shop_id) OR public.can_fulfil_category(admin_id, shop_id, category)));

DROP POLICY IF EXISTS custom_fields_tenant_member_select ON public.custom_fields;
CREATE POLICY custom_fields_tenant_member_select ON public.custom_fields FOR SELECT TO authenticated
  USING (deleted_at IS NULL AND is_visible IS TRUE
    AND (public.is_super_admin(auth.uid()) OR admin_id = public.get_user_admin_id_secure(auth.uid()))
    AND (is_standard OR public.tenant_feature_enabled(admin_id, 'custom_fields')));

-- ============ 3. Signed-out devices are blocked by the server ============
CREATE TABLE IF NOT EXISTS private.revoked_auth_sessions (
  session_id text PRIMARY KEY,
  user_id uuid NOT NULL,
  revoked_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE private.revoked_auth_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.revoked_auth_sessions FROM PUBLIC, anon, authenticated;

ALTER TABLE public.user_sessions ADD COLUMN IF NOT EXISTS auth_session_id text;

CREATE OR REPLACE FUNCTION public.track_user_session()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE sid text := auth.jwt()->>'session_id';
BEGIN
  IF auth.uid() IS NULL OR COALESCE(auth.role(),'') = 'service_role' THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.admin_id := public.get_user_admin_id_secure(auth.uid());
    NEW.revoked_at := NULL;
    NEW.auth_session_id := sid;
    NEW.created_at := now();
    RETURN NEW;
  END IF;
  NEW.created_at := OLD.created_at;
  IF NEW.revoked_at IS NOT DISTINCT FROM OLD.revoked_at THEN
    IF auth.uid() = OLD.user_id THEN
      NEW.auth_session_id := COALESCE(sid, OLD.auth_session_id);
      -- a device that is still signed out stays signed out, even after signing in again
      IF NEW.revoked_at IS NOT NULL AND sid IS NOT NULL THEN
        INSERT INTO private.revoked_auth_sessions(session_id, user_id) VALUES (sid, OLD.user_id) ON CONFLICT DO NOTHING;
      END IF;
    ELSE
      NEW.auth_session_id := OLD.auth_session_id;
    END IF;
  ELSE
    NEW.auth_session_id := OLD.auth_session_id;
    IF NEW.revoked_at IS NOT NULL AND OLD.auth_session_id IS NOT NULL THEN
      INSERT INTO private.revoked_auth_sessions(session_id, user_id) VALUES (OLD.auth_session_id, OLD.user_id) ON CONFLICT DO NOTHING;
    ELSIF NEW.revoked_at IS NULL THEN
      DELETE FROM private.revoked_auth_sessions WHERE user_id = OLD.user_id AND session_id = OLD.auth_session_id;
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.track_user_session() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS track_user_session_trg ON public.user_sessions;
CREATE TRIGGER track_user_session_trg BEFORE INSERT OR UPDATE ON public.user_sessions FOR EACH ROW EXECUTE FUNCTION public.track_user_session();

CREATE OR REPLACE FUNCTION public.get_user_role_secure(user_uuid uuid)
 RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$ SELECT r.role FROM public.user_roles r JOIN public.profiles p ON p.id=r.user_id WHERE p.id=user_uuid AND p.status='active' AND p.deleted_at IS NULL AND (p.admin_id IS NULL OR p.admin_id=p.id OR EXISTS(SELECT 1 FROM public.profiles a WHERE a.id=p.admin_id AND a.status='active' AND a.deleted_at IS NULL)) AND (user_uuid=auth.uid() OR auth.role()='service_role') AND NOT EXISTS(SELECT 1 FROM private.revoked_auth_sessions x WHERE x.session_id = (auth.jwt()->>'session_id')) LIMIT 1 $function$;

CREATE OR REPLACE FUNCTION public.get_user_admin_id_secure(user_uuid uuid)
 RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$ SELECT CASE WHEN r.role IN ('admin','super_admin') THEN p.id ELSE p.admin_id END FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id WHERE p.id=user_uuid AND p.status='active' AND p.deleted_at IS NULL AND (p.admin_id IS NULL OR p.admin_id=p.id OR EXISTS(SELECT 1 FROM public.profiles a WHERE a.id=p.admin_id AND a.status='active' AND a.deleted_at IS NULL)) AND (user_uuid=auth.uid() OR auth.role()='service_role') AND NOT EXISTS(SELECT 1 FROM private.revoked_auth_sessions x WHERE x.session_id = (auth.jwt()->>'session_id')) LIMIT 1 $function$;

-- App health sessions always belong to the caller's own business
CREATE OR REPLACE FUNCTION public.pin_app_session_tenant()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL OR COALESCE(auth.role(),'') = 'service_role' THEN RETURN NEW; END IF;
  NEW.admin_id := public.get_user_admin_id_secure(auth.uid());
  IF TG_OP = 'UPDATE' THEN NEW.user_id := OLD.user_id; NEW.created_at := OLD.created_at; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.pin_app_session_tenant() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS pin_app_session_tenant_trg ON public.app_sessions;
CREATE TRIGGER pin_app_session_tenant_trg BEFORE INSERT OR UPDATE ON public.app_sessions FOR EACH ROW EXECUTE FUNCTION public.pin_app_session_tenant();

-- ============ 4. Error reports ============
DROP POLICY IF EXISTS client_errors_select_scoped ON public.client_errors;
CREATE POLICY client_errors_select_scoped ON public.client_errors FOR SELECT TO authenticated
  USING (public.is_super_admin(auth.uid()));

CREATE OR REPLACE FUNCTION public.strip_client_error_url()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF NEW.url IS NOT NULL THEN NEW.url := split_part(split_part(NEW.url, '#', 1), '?', 1); END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.strip_client_error_url() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS strip_client_error_url_trg ON public.client_errors;
CREATE TRIGGER strip_client_error_url_trg BEFORE INSERT OR UPDATE ON public.client_errors FOR EACH ROW EXECUTE FUNCTION public.strip_client_error_url();
UPDATE public.client_errors SET url = split_part(split_part(url, '#', 1), '?', 1) WHERE url ~ '[?#]';

-- ============ 5. Narrower read access ============
DROP POLICY IF EXISTS saved_views_select ON public.saved_views;
CREATE POLICY saved_views_select ON public.saved_views FOR SELECT TO authenticated
  USING (
    (deleted_at IS NULL OR owner_id = auth.uid() OR public.get_user_role_secure(auth.uid()) IN ('admin','super_admin'))
    AND (public.is_super_admin(auth.uid()) OR owner_id = auth.uid() OR (admin_id = public.get_user_admin_id_secure(auth.uid()) AND (
      scope = 'tenant'
      OR (scope = 'shop' AND shop_id IS NOT NULL AND shop_id = public.get_user_shop_id_secure(auth.uid()))
      OR (scope = 'shop' AND public.get_user_role_secure(auth.uid()) IN ('admin','super_admin')))))
  );

DROP POLICY IF EXISTS shop_targets_select ON public.shop_targets;
CREATE POLICY shop_targets_select ON public.shop_targets FOR SELECT TO authenticated
  USING (public.is_super_admin(auth.uid()) OR (admin_id = public.get_user_admin_id_secure(auth.uid()) AND (
    public.get_user_role_secure(auth.uid()) = 'admin'
    OR (public.get_user_role_secure(auth.uid()) = 'manager' AND (shop_id IS NULL OR shop_id = public.get_user_shop_id_secure(auth.uid()))))));

DROP POLICY IF EXISTS ai_usage_admin_read_own_tenant ON public.ai_usage_log;
CREATE POLICY ai_usage_admin_read_own_tenant ON public.ai_usage_log FOR SELECT TO authenticated
  USING (admin_id = public.get_user_admin_id_secure(auth.uid()) AND (public.get_user_role_secure(auth.uid()) = 'admin' OR user_id = auth.uid()));

DROP POLICY IF EXISTS gd_custom_values_all ON public.gd_entry_custom_values;
CREATE POLICY gd_custom_values_all ON public.gd_entry_custom_values FOR ALL TO authenticated
  USING (
    (public.is_super_admin((SELECT auth.uid())) OR EXISTS (
      SELECT 1 FROM public.goods_damaged_entries gde
      WHERE gde.id = gd_entry_custom_values.gd_entry_id AND (
        (gde.employee_id = (SELECT auth.uid()) AND public.can_operate_shop(gde.admin_id, gde.shop_id))
        OR (public.get_user_role_secure((SELECT auth.uid())) IN ('admin','super_admin','manager')
            AND gde.admin_id = public.get_user_admin_id_secure((SELECT auth.uid()))
            AND (public.get_user_role_secure((SELECT auth.uid())) IN ('admin','super_admin')
                 OR (gde.shop_id IS NOT NULL AND gde.shop_id = public.get_user_shop_id_secure((SELECT auth.uid()))))))))
    AND (public.get_user_role_secure((SELECT auth.uid())) IN ('admin','super_admin') OR EXISTS (
      SELECT 1 FROM public.custom_fields f
      WHERE f.id = gd_entry_custom_values.custom_field_id AND f.deleted_at IS NULL AND f.is_visible IS TRUE
        AND (public.get_user_role_secure((SELECT auth.uid())) = 'manager' OR f.field_type <> 'phone')))
  )
  WITH CHECK (
    public.is_super_admin((SELECT auth.uid())) OR EXISTS (
      SELECT 1 FROM public.goods_damaged_entries gde
      WHERE gde.id = gd_entry_custom_values.gd_entry_id AND (
        (gde.employee_id = (SELECT auth.uid()) AND public.can_operate_shop(gde.admin_id, gde.shop_id))
        OR (public.get_user_role_secure((SELECT auth.uid())) IN ('admin','super_admin','manager')
            AND gde.admin_id = public.get_user_admin_id_secure((SELECT auth.uid()))
            AND (public.get_user_role_secure((SELECT auth.uid())) IN ('admin','super_admin')
                 OR (gde.shop_id IS NOT NULL AND gde.shop_id = public.get_user_shop_id_secure((SELECT auth.uid())))))))
  );

-- ============ 6. A missing profile is not turned into an admin while sign-up is off ============
CREATE OR REPLACE FUNCTION public.ensure_current_profile()
 RETURNS profiles LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  auth_user record;
  profile_row public.profiles%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT * INTO profile_row FROM public.profiles WHERE id = auth.uid() LIMIT 1;
  IF FOUND THEN RETURN profile_row; END IF;

  IF NOT COALESCE((SELECT (s.value #>> '{}') = 'true' FROM public.app_settings s WHERE s.key = 'signup_enabled' AND s.admin_id IS NULL LIMIT 1), false) THEN
    RAISE EXCEPTION 'This account is not set up. Please ask your administrator.';
  END IF;

  SELECT id, email, raw_user_meta_data INTO auth_user FROM auth.users WHERE id = auth.uid() LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'Authenticated user not found'; END IF;

  INSERT INTO public.profiles (id, email, name, user_id, role, admin_id, shop_id, status)
  VALUES (auth_user.id, auth_user.email,
    COALESCE(NULLIF(auth_user.raw_user_meta_data->>'name', ''), auth_user.email, 'New User'),
    auth_user.email, 'admin', auth_user.id, NULL, 'active')
  RETURNING * INTO profile_row;
  RETURN profile_row;
END;
$function$;