CREATE OR REPLACE FUNCTION private.tenant_feature_enabled(_admin_id uuid, _feature text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.is_super_admin(auth.uid()) OR (
    _admin_id = public.get_user_admin_id_secure(auth.uid())
    AND COALESCE((SELECT CASE _feature WHEN 'requirements' THEN p.requirements_enabled WHEN 'custom_fields' THEN p.custom_fields_enabled END
                  FROM public.profiles p WHERE p.id = _admin_id), false))
$$;
REVOKE ALL ON FUNCTION private.tenant_feature_enabled(uuid, text) FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.tenant_feature_enabled(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.tenant_feature_enabled(_admin_id uuid, _feature text)
RETURNS boolean LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  SELECT private.tenant_feature_enabled(_admin_id, _feature)
$$;
REVOKE ALL ON FUNCTION public.tenant_feature_enabled(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.tenant_feature_enabled(uuid, text) TO authenticated, service_role;

DROP POLICY IF EXISTS no_client_access ON private.revoked_auth_sessions;
CREATE POLICY no_client_access ON private.revoked_auth_sessions FOR ALL TO authenticated, anon USING (false) WITH CHECK (false);