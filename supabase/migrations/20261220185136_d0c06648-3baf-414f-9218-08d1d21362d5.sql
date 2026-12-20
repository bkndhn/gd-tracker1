DO $$
BEGIN
  IF public.mask_customer_phone('9876543210') IS DISTINCT FROM '98••• ••210'
    OR public.mask_customer_phone('+91 9876543210') IS DISTINCT FROM '98••• ••210'
    OR public.mask_customer_phone('1234') IS DISTINCT FROM '••• ••' THEN
    RAISE EXCEPTION 'Phone masking regression';
  END IF;
  IF has_function_privilege('anon', 'public.get_visit_custom_values(uuid[],uuid[])', 'EXECUTE')
    OR has_function_privilege('anon', 'public.find_visit_ids_by_phone(text)', 'EXECUTE')
    OR has_function_privilege('anon', 'private.get_visit_custom_values(uuid[],uuid[])', 'EXECUTE')
    OR has_function_privilege('anon', 'private.find_visit_ids_by_phone(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous phone lookup access regression';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc WHERE oid IN ('public.get_visit_custom_values(uuid[],uuid[])'::regprocedure, 'public.find_visit_ids_by_phone(text)'::regprocedure) AND prosecdef) THEN
    RAISE EXCEPTION 'Public phone wrappers must use caller privileges';
  END IF;
END $$;