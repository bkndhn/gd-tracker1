CREATE OR REPLACE FUNCTION public.gd_image_upload_within_limits(_object_name text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  parts text[] := storage.foldername(_object_name);
  tenant uuid;
  per_entry integer;
  total integer;
  used bigint;
BEGIN
  IF public.plan_limit_exempt() THEN RETURN true; END IF;
  IF parts[1] IS NULL OR parts[2] IS NULL
     OR parts[1] !~ '^[0-9a-fA-F-]{36}$' OR parts[2] !~ '^[0-9a-fA-F-]{36}$' THEN RETURN false; END IF;
  tenant := parts[1]::uuid;
  IF tenant IS DISTINCT FROM public.get_user_admin_id_secure(auth.uid()) THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('plan_limit:image_files:' || tenant::text, 0));
  SELECT COALESCE(max_images_per_entry, 10), max_images_total INTO per_entry, total FROM public.profiles WHERE id = tenant;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT count(*) INTO used FROM storage.objects WHERE bucket_id = 'gd-entry-images' AND name LIKE parts[1] || '/' || parts[2] || '/%';
  IF used >= per_entry THEN RETURN false; END IF;
  IF total IS NOT NULL THEN
    SELECT count(*) INTO used FROM storage.objects WHERE bucket_id = 'gd-entry-images' AND name LIKE parts[1] || '/%';
    IF used >= total THEN RETURN false; END IF;
  END IF;
  RETURN true;
END $$;