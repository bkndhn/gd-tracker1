CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

ALTER FUNCTION public.get_visit_custom_values(uuid[], uuid[]) SET SCHEMA private;
ALTER FUNCTION public.find_visit_ids_by_phone(text) SET SCHEMA private;
REVOKE ALL ON FUNCTION private.get_visit_custom_values(uuid[], uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.find_visit_ids_by_phone(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.get_visit_custom_values(uuid[], uuid[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.find_visit_ids_by_phone(text) TO authenticated, service_role;

CREATE FUNCTION public.get_visit_custom_values(_entry_ids uuid[], _field_ids uuid[])
RETURNS TABLE (gd_entry_id uuid, custom_field_id uuid, custom_field_option_id uuid, value text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public
AS $$ SELECT * FROM private.get_visit_custom_values(_entry_ids, _field_ids) $$;
REVOKE ALL ON FUNCTION public.get_visit_custom_values(uuid[], uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_visit_custom_values(uuid[], uuid[]) TO authenticated, service_role;

CREATE FUNCTION public.find_visit_ids_by_phone(_phone text)
RETURNS TABLE (gd_entry_id uuid)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public
AS $$ SELECT * FROM private.find_visit_ids_by_phone(_phone) $$;
REVOKE ALL ON FUNCTION public.find_visit_ids_by_phone(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.find_visit_ids_by_phone(text) TO authenticated, service_role;