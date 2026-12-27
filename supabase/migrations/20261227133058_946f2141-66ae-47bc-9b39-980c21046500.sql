CREATE TABLE IF NOT EXISTS private.password_change_required (
  user_id uuid PRIMARY KEY,
  password_fingerprint text NOT NULL,
  required_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON private.password_change_required FROM PUBLIC, anon, authenticated;
ALTER TABLE private.password_change_required ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION private.password_change_pending()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT EXISTS (SELECT 1 FROM private.password_change_required r WHERE r.user_id = (SELECT auth.uid())) $$;
REVOKE ALL ON FUNCTION private.password_change_pending() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.password_change_pending() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.password_change_pending()
RETURNS boolean LANGUAGE sql STABLE SET search_path = ''
AS $$ SELECT private.password_change_pending() $$;
REVOKE ALL ON FUNCTION public.password_change_pending() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.password_change_pending() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.require_password_change(_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  caller uuid := auth.uid();
  is_service boolean := coalesce(auth.jwt() ->> 'role', '') = 'service_role';
  fp text;
BEGIN
  IF NOT is_service THEN
    IF caller IS NULL THEN RAISE EXCEPTION 'Sign-in required'; END IF;
    IF caller <> _user_id
       AND NOT public.is_super_admin(caller)
       AND NOT EXISTS (
         SELECT 1 FROM public.profiles t
         JOIN public.user_roles ur ON ur.user_id = caller AND ur.role = 'admin'
         WHERE t.id = _user_id AND t.admin_id = caller
       ) THEN
      RAISE EXCEPTION 'Not allowed for this account';
    END IF;
  END IF;
  SELECT encode(sha256(convert_to(coalesce(u.encrypted_password, ''), 'UTF8')), 'hex') INTO fp
  FROM auth.users u WHERE u.id = _user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Account not found'; END IF;
  INSERT INTO private.password_change_required (user_id, password_fingerprint)
  VALUES (_user_id, fp)
  ON CONFLICT (user_id) DO UPDATE SET password_fingerprint = EXCLUDED.password_fingerprint, required_at = now();
END $$;
REVOKE ALL ON FUNCTION public.require_password_change(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.require_password_change(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.complete_password_change()
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  caller uuid := auth.uid();
  stored text;
  current_fp text;
BEGIN
  IF caller IS NULL THEN RAISE EXCEPTION 'Sign-in required'; END IF;
  SELECT r.password_fingerprint INTO stored FROM private.password_change_required r WHERE r.user_id = caller;
  IF NOT FOUND THEN RETURN true; END IF;
  SELECT encode(sha256(convert_to(coalesce(u.encrypted_password, ''), 'UTF8')), 'hex') INTO current_fp
  FROM auth.users u WHERE u.id = caller;
  IF current_fp IS NULL OR current_fp = stored THEN RETURN false; END IF;
  DELETE FROM private.password_change_required r WHERE r.user_id = caller;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.complete_password_change() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_password_change() TO authenticated;

DO $$
DECLARE t text; cond text;
BEGIN
  FOR t IN
    SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity
  LOOP
    cond := CASE
      WHEN t = 'profiles' THEN ' OR id = (SELECT auth.uid())'
      WHEN t IN ('user_roles', 'user_sessions', 'app_sessions', 'client_errors') THEN ' OR user_id = (SELECT auth.uid())'
      ELSE '' END;
    EXECUTE format('DROP POLICY IF EXISTS password_change_gate ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY password_change_gate ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (NOT (SELECT private.password_change_pending())%s) WITH CHECK (NOT (SELECT private.password_change_pending())%s)',
      t, cond, cond);
  END LOOP;
END $$;

DROP POLICY IF EXISTS password_change_gate ON storage.objects;
CREATE POLICY password_change_gate ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (SELECT private.password_change_pending()))
  WITH CHECK (NOT (SELECT private.password_change_pending()));

CREATE OR REPLACE FUNCTION public.find_visit_ids_by_phone(_phone text)
RETURNS TABLE(gd_entry_id uuid) LANGUAGE sql STABLE SET search_path TO 'public'
AS $$ SELECT * FROM private.find_visit_ids_by_phone(_phone) WHERE NOT private.password_change_pending() $$;

CREATE OR REPLACE FUNCTION public.get_visit_custom_values(_entry_ids uuid[], _field_ids uuid[])
RETURNS TABLE(gd_entry_id uuid, custom_field_id uuid, custom_field_option_id uuid, value text) LANGUAGE sql STABLE SET search_path TO 'public'
AS $$ SELECT * FROM private.get_visit_custom_values(_entry_ids, _field_ids) WHERE NOT private.password_change_pending() $$;