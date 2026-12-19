CREATE OR REPLACE FUNCTION public.plan_limit_exempt()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT COALESCE(auth.uid() IS NULL OR COALESCE(auth.role(),'') = 'service_role' OR public.is_super_admin(auth.uid()), false)
$$;
REVOKE EXECUTE ON FUNCTION public.plan_limit_exempt() FROM PUBLIC, anon;

CREATE OR REPLACE FUNCTION public.enforce_plan_limits()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  tenant uuid;
  lim public.profiles%ROWTYPE;
  f public.custom_fields%ROWTYPE;
  used bigint;
  restoring boolean := false;
BEGIN
  IF public.plan_limit_exempt() THEN RETURN NEW; END IF;

  IF TG_TABLE_NAME = 'custom_fields' THEN
    -- Only the system may mark a field as built-in
    IF TG_OP = 'INSERT' THEN NEW.is_standard := false; NEW.standard_key := NULL;
    ELSE NEW.is_standard := OLD.is_standard; NEW.standard_key := OLD.standard_key; END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    restoring := (to_jsonb(OLD)->>'deleted_at') IS NOT NULL AND (to_jsonb(NEW)->>'deleted_at') IS NULL;
    IF NOT restoring THEN RETURN NEW; END IF;
  END IF;

  IF TG_TABLE_NAME IN ('shops','custom_fields','goods_damaged_entries','stock_requirements') THEN
    tenant := (to_jsonb(NEW)->>'admin_id')::uuid;
  ELSIF TG_TABLE_NAME = 'custom_field_options' THEN
    SELECT * INTO f FROM public.custom_fields WHERE id = NEW.custom_field_id;
    tenant := f.admin_id;
  ELSIF TG_TABLE_NAME = 'gd_entry_images' THEN
    SELECT admin_id INTO tenant FROM public.goods_damaged_entries WHERE id = NEW.gd_entry_id;
  END IF;
  IF tenant IS NULL THEN RETURN NEW; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('plan_limit:' || TG_TABLE_NAME || ':' || tenant::text, 0));
  SELECT * INTO lim FROM public.profiles WHERE id = tenant;

  IF TG_TABLE_NAME = 'shops' THEN
    SELECT count(*) INTO used FROM public.shops WHERE admin_id = tenant AND deleted_at IS NULL AND id <> NEW.id;
    IF used >= COALESCE(lim.max_shops, 5) THEN RAISE EXCEPTION 'Shop limit reached for this account'; END IF;

  ELSIF TG_TABLE_NAME = 'custom_fields' THEN
    IF NOT NEW.is_standard THEN
      IF NOT COALESCE(lim.custom_fields_enabled, true) THEN RAISE EXCEPTION 'Custom fields are not enabled for this account'; END IF;
      SELECT count(*) INTO used FROM public.custom_fields WHERE admin_id = tenant AND deleted_at IS NULL AND NOT is_standard AND id <> NEW.id;
      IF used >= COALESCE(lim.max_custom_fields, 5) THEN RAISE EXCEPTION 'Custom field limit reached for this account'; END IF;
    END IF;

  ELSIF TG_TABLE_NAME = 'custom_field_options' THEN
    SELECT count(*) INTO used FROM public.custom_field_options WHERE custom_field_id = NEW.custom_field_id AND deleted_at IS NULL AND id <> NEW.id;
    IF used >= COALESCE(lim.max_options_per_field, 20) THEN RAISE EXCEPTION 'Option limit reached for this field'; END IF;
    IF (f.standard_key = 'shop' OR lower(f.name) = 'shop') AND used >= COALESCE(lim.max_shops, 5) THEN RAISE EXCEPTION 'Shop limit reached for this account'; END IF;

  ELSIF TG_TABLE_NAME = 'goods_damaged_entries' THEN
    IF lim.max_entries IS NOT NULL THEN
      SELECT count(*) INTO used FROM public.goods_damaged_entries WHERE admin_id = tenant;
      IF used >= lim.max_entries THEN RAISE EXCEPTION 'Visit limit reached for this account'; END IF;
    END IF;

  ELSIF TG_TABLE_NAME = 'stock_requirements' THEN
    IF lim.max_requirements_monthly IS NOT NULL THEN
      SELECT count(*) INTO used FROM public.stock_requirements WHERE admin_id = tenant AND created_at >= date_trunc('month', now());
      IF used >= lim.max_requirements_monthly THEN RAISE EXCEPTION 'Monthly requirement limit reached for this account'; END IF;
    END IF;

  ELSIF TG_TABLE_NAME = 'gd_entry_images' THEN
    SELECT count(*) INTO used FROM public.gd_entry_images WHERE gd_entry_id = NEW.gd_entry_id;
    IF used >= COALESCE(lim.max_images_per_entry, 10) THEN RAISE EXCEPTION 'Image limit reached for this visit'; END IF;
    IF lim.max_images_total IS NOT NULL THEN
      SELECT count(*) INTO used FROM public.gd_entry_images i JOIN public.goods_damaged_entries g ON g.id = i.gd_entry_id WHERE g.admin_id = tenant;
      IF used >= lim.max_images_total THEN RAISE EXCEPTION 'Total image limit reached for this account'; END IF;
    END IF;
  END IF;

  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.enforce_plan_limits() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS enforce_plan_limits ON public.shops;
CREATE TRIGGER enforce_plan_limits BEFORE INSERT OR UPDATE ON public.shops FOR EACH ROW EXECUTE FUNCTION public.enforce_plan_limits();
DROP TRIGGER IF EXISTS enforce_plan_limits ON public.custom_fields;
CREATE TRIGGER enforce_plan_limits BEFORE INSERT OR UPDATE ON public.custom_fields FOR EACH ROW EXECUTE FUNCTION public.enforce_plan_limits();
DROP TRIGGER IF EXISTS enforce_plan_limits ON public.custom_field_options;
CREATE TRIGGER enforce_plan_limits BEFORE INSERT OR UPDATE ON public.custom_field_options FOR EACH ROW EXECUTE FUNCTION public.enforce_plan_limits();
DROP TRIGGER IF EXISTS enforce_plan_limits ON public.goods_damaged_entries;
CREATE TRIGGER enforce_plan_limits BEFORE INSERT ON public.goods_damaged_entries FOR EACH ROW EXECUTE FUNCTION public.enforce_plan_limits();
DROP TRIGGER IF EXISTS enforce_plan_limits ON public.stock_requirements;
CREATE TRIGGER enforce_plan_limits BEFORE INSERT ON public.stock_requirements FOR EACH ROW EXECUTE FUNCTION public.enforce_plan_limits();
DROP TRIGGER IF EXISTS enforce_plan_limits ON public.gd_entry_images;
CREATE TRIGGER enforce_plan_limits BEFORE INSERT ON public.gd_entry_images FOR EACH ROW EXECUTE FUNCTION public.enforce_plan_limits();

-- Photo file uploads must also stay inside the account's photo limits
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
REVOKE EXECUTE ON FUNCTION public.gd_image_upload_within_limits(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gd_image_upload_within_limits(text) TO authenticated, service_role;

ALTER POLICY gd_entry_images_insert_own ON storage.objects
  WITH CHECK (bucket_id = 'gd-entry-images' AND public.can_access_gd_storage_path(bucket_id, name) AND public.gd_image_upload_within_limits(name));

-- Follow-up records (customer phone numbers) are for admins and shop managers only
ALTER POLICY follow_ups_select ON public.follow_ups
  USING (public.can_operate_shop(admin_id, shop_id) AND public.get_user_role_secure((select auth.uid())) IN ('admin','super_admin','manager'));
ALTER POLICY follow_ups_update ON public.follow_ups
  USING (public.can_operate_shop(admin_id, shop_id) AND public.get_user_role_secure((select auth.uid())) IN ('admin','super_admin','manager'))
  WITH CHECK (public.can_operate_shop(admin_id, shop_id) AND public.get_user_role_secure((select auth.uid())) IN ('admin','super_admin','manager'));