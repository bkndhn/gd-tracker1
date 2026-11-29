
-- 1. Identity helpers: only answer for the caller (or trusted server code); paused/removed accounts get no role
CREATE OR REPLACE FUNCTION public.get_user_role_secure(user_uuid uuid)
 RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT role FROM public.profiles
  WHERE id = user_uuid AND deleted_at IS NULL AND status = 'active'
    AND (user_uuid = auth.uid() OR auth.uid() IS NULL OR auth.role() = 'service_role')
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.get_user_admin_id_secure(user_uuid uuid)
 RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT CASE WHEN role IN ('admin','super_admin') THEN id ELSE admin_id END
  FROM public.profiles
  WHERE id = user_uuid AND deleted_at IS NULL AND status = 'active'
    AND (user_uuid = auth.uid() OR auth.uid() IS NULL OR auth.role() = 'service_role')
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.get_user_shop_id_secure(user_uuid uuid)
 RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT shop_id FROM public.profiles
  WHERE id = user_uuid AND deleted_at IS NULL AND status = 'active'
    AND (user_uuid = auth.uid() OR auth.uid() IS NULL OR auth.role() = 'service_role')
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_super_admin(user_uuid uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT EXISTS(
    SELECT 1 FROM public.profiles
    WHERE id = user_uuid AND role = 'super_admin' AND deleted_at IS NULL
      AND (user_uuid = auth.uid() OR auth.uid() IS NULL OR auth.role() = 'service_role')
  );
$$;

-- 2. Storage access: exact path match, removed/paused users denied
CREATE OR REPLACE FUNCTION public.can_access_gd_storage_path(_bucket_id text, _object_name text)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT
    CASE
      WHEN auth.uid() IS NULL THEN false
      WHEN public.get_user_role_secure(auth.uid()) IS NULL THEN false
      WHEN public.is_super_admin(auth.uid()) THEN _bucket_id IN ('gd-entry-images','gd-voice-notes')
      WHEN _bucket_id = 'gd-entry-images' THEN
        ((storage.foldername(_object_name))[1] = public.get_user_admin_id_secure(auth.uid())::text)
        OR EXISTS (
          SELECT 1 FROM public.gd_entry_images gi
          JOIN public.goods_damaged_entries ge ON ge.id = gi.gd_entry_id
          WHERE replace(split_part(split_part(gi.image_url, '/gd-entry-images/', 2), '?', 1), '%20', ' ') = _object_name
            AND (storage.foldername(_object_name))[1] = ge.admin_id::text
            AND (ge.admin_id = public.get_user_admin_id_secure(auth.uid())
                 OR ge.employee_id = auth.uid()
                 OR ge.shop_id = public.get_user_shop_id_secure(auth.uid()))
        )
      WHEN _bucket_id = 'gd-voice-notes' THEN
        ((storage.foldername(_object_name))[1] = public.get_user_admin_id_secure(auth.uid())::text)
        OR EXISTS (
          SELECT 1 FROM public.goods_damaged_entries ge
          WHERE replace(split_part(split_part(ge.voice_note_url, '/gd-voice-notes/', 2), '?', 1), '%20', ' ') = _object_name
            AND (storage.foldername(_object_name))[1] = ge.admin_id::text
            AND (ge.admin_id = public.get_user_admin_id_secure(auth.uid())
                 OR ge.employee_id = auth.uid()
                 OR ge.shop_id = public.get_user_shop_id_secure(auth.uid()))
        )
      ELSE false
    END;
$$;

-- 3. Image URLs must point at this app's storage
CREATE OR REPLACE FUNCTION public.validate_gd_entry_image_url()
 RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.image_url !~ '^https://[a-z0-9]+\.supabase\.co/storage/v1/object/(sign|public)/gd-entry-images/[^"''<>\s]+$' THEN
    RAISE EXCEPTION 'Invalid image URL';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS validate_gd_entry_image_url_trg ON public.gd_entry_images;
CREATE TRIGGER validate_gd_entry_image_url_trg BEFORE INSERT OR UPDATE OF image_url ON public.gd_entry_images
FOR EACH ROW EXECUTE FUNCTION public.validate_gd_entry_image_url();

-- 4. Device sign-outs can't be undone by the signed-out user
CREATE OR REPLACE FUNCTION public.protect_session_revocation()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  IF OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at
     AND NOT public.is_super_admin(auth.uid())
     AND NOT (public.get_user_role_secure(auth.uid()) = 'admin' AND OLD.admin_id = auth.uid())
     AND auth.uid() IS NOT NULL THEN
    NEW.revoked_at := OLD.revoked_at;
  END IF;
  IF NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.admin_id IS DISTINCT FROM OLD.admin_id THEN
    IF auth.uid() IS NOT NULL AND NOT public.is_super_admin(auth.uid()) THEN
      NEW.user_id := OLD.user_id; NEW.admin_id := OLD.admin_id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS protect_session_revocation_trg ON public.user_sessions;
CREATE TRIGGER protect_session_revocation_trg BEFORE UPDATE ON public.user_sessions
FOR EACH ROW EXECUTE FUNCTION public.protect_session_revocation();
