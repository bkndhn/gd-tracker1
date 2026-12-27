ALTER FUNCTION public.require_password_change(uuid) SET SCHEMA private;
ALTER FUNCTION public.complete_password_change() SET SCHEMA private;
REVOKE ALL ON FUNCTION private.require_password_change(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.complete_password_change() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.require_password_change(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.complete_password_change() TO authenticated;

CREATE OR REPLACE FUNCTION public.require_password_change(_user_id uuid)
RETURNS void LANGUAGE sql SET search_path = ''
AS $$ SELECT private.require_password_change(_user_id) $$;
REVOKE ALL ON FUNCTION public.require_password_change(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.require_password_change(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.complete_password_change()
RETURNS boolean LANGUAGE sql SET search_path = ''
AS $$ SELECT private.complete_password_change() $$;
REVOKE ALL ON FUNCTION public.complete_password_change() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_password_change() TO authenticated;

CREATE POLICY "No direct access" ON private.password_change_required AS RESTRICTIVE FOR ALL TO public USING (false) WITH CHECK (false);