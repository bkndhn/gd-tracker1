ALTER POLICY gd_custom_values_all ON public.gd_entry_custom_values
USING (
  (
    public.is_super_admin((select auth.uid()))
    OR EXISTS (
      SELECT 1 FROM public.goods_damaged_entries gde
      WHERE gde.id = gd_entry_custom_values.gd_entry_id
        AND (
          gde.employee_id = (select auth.uid())
          OR (
            public.get_user_role_secure((select auth.uid())) IN ('admin','super_admin','manager')
            AND gde.admin_id = public.get_user_admin_id_secure((select auth.uid()))
            AND (
              public.get_user_role_secure((select auth.uid())) IN ('admin','super_admin')
              OR (gde.shop_id IS NOT NULL AND gde.shop_id = public.get_user_shop_id_secure((select auth.uid())))
            )
          )
        )
    )
  )
  AND (
    public.get_user_role_secure((select auth.uid())) IN ('admin','super_admin','manager')
    OR NOT EXISTS (
      SELECT 1 FROM public.custom_fields f
      WHERE f.id = gd_entry_custom_values.custom_field_id
        AND f.field_type = 'phone'
    )
  )
);

CREATE OR REPLACE FUNCTION public.mask_customer_phone(_phone text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT CASE
    WHEN _phone IS NULL THEN NULL
    WHEN length(right(regexp_replace(_phone, '[^0-9]', '', 'g'), 10)) < 5 THEN '••• ••'
    ELSE left(right(regexp_replace(_phone, '[^0-9]', '', 'g'), 10), 2)
      || '••• ••'
      || right(right(regexp_replace(_phone, '[^0-9]', '', 'g'), 10), 3)
  END
$$;
REVOKE ALL ON FUNCTION public.mask_customer_phone(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_visit_custom_values(_entry_ids uuid[], _field_ids uuid[])
RETURNS TABLE (
  gd_entry_id uuid,
  custom_field_id uuid,
  custom_field_option_id uuid,
  value text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  actor_id uuid := auth.uid();
  actor_role text;
BEGIN
  IF actor_id IS NULL THEN
    RAISE EXCEPTION 'Sign-in required';
  END IF;
  IF coalesce(array_length(_entry_ids, 1), 0) NOT BETWEEN 1 AND 200
     OR coalesce(array_length(_field_ids, 1), 0) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'Invalid visit or field selection';
  END IF;

  actor_role := public.get_user_role_secure(actor_id);
  IF actor_role IS NULL THEN
    RAISE EXCEPTION 'Active account required';
  END IF;

  RETURN QUERY
  SELECT
    v.gd_entry_id,
    v.custom_field_id,
    CASE
      WHEN f.field_type = 'phone' AND actor_role = 'user' THEN NULL::uuid
      ELSE v.custom_field_option_id
    END,
    CASE
      WHEN f.field_type = 'phone' AND actor_role = 'user'
        THEN public.mask_customer_phone(coalesce(o.value, v.value))
      ELSE v.value
    END
  FROM public.gd_entry_custom_values v
  JOIN public.custom_fields f ON f.id = v.custom_field_id
  JOIN public.goods_damaged_entries g ON g.id = v.gd_entry_id
  LEFT JOIN public.custom_field_options o ON o.id = v.custom_field_option_id
  WHERE v.requirement_id IS NULL
    AND v.gd_entry_id = ANY(_entry_ids)
    AND v.custom_field_id = ANY(_field_ids)
    AND (
      actor_role = 'super_admin'
      OR (
        actor_role = 'admin'
        AND g.admin_id = public.get_user_admin_id_secure(actor_id)
      )
      OR (
        actor_role = 'manager'
        AND g.admin_id = public.get_user_admin_id_secure(actor_id)
        AND g.shop_id = public.get_user_shop_id_secure(actor_id)
      )
      OR (
        actor_role = 'user'
        AND g.employee_id = actor_id
        AND public.can_operate_shop(g.admin_id, g.shop_id)
      )
    );
END
$$;
REVOKE ALL ON FUNCTION public.get_visit_custom_values(uuid[], uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_visit_custom_values(uuid[], uuid[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.find_visit_ids_by_phone(_phone text)
RETURNS TABLE (gd_entry_id uuid)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  actor_id uuid := auth.uid();
  actor_role text;
  phone_digits text := right(regexp_replace(coalesce(_phone, ''), '[^0-9]', '', 'g'), 10);
BEGIN
  IF actor_id IS NULL THEN
    RAISE EXCEPTION 'Sign-in required';
  END IF;
  IF length(phone_digits) <> 10 THEN
    RAISE EXCEPTION 'A complete phone number is required';
  END IF;

  actor_role := public.get_user_role_secure(actor_id);
  IF actor_role IS NULL THEN
    RAISE EXCEPTION 'Active account required';
  END IF;

  RETURN QUERY
  SELECT DISTINCT v.gd_entry_id
  FROM public.gd_entry_custom_values v
  JOIN public.custom_fields f ON f.id = v.custom_field_id
  JOIN public.goods_damaged_entries g ON g.id = v.gd_entry_id
  LEFT JOIN public.custom_field_options o ON o.id = v.custom_field_option_id
  WHERE v.requirement_id IS NULL
    AND f.field_type = 'phone'
    AND right(regexp_replace(coalesce(o.value, v.value), '[^0-9]', '', 'g'), 10) = phone_digits
    AND (
      actor_role = 'super_admin'
      OR (
        actor_role = 'admin'
        AND g.admin_id = public.get_user_admin_id_secure(actor_id)
      )
      OR (
        actor_role = 'manager'
        AND g.admin_id = public.get_user_admin_id_secure(actor_id)
        AND g.shop_id = public.get_user_shop_id_secure(actor_id)
      )
      OR (
        actor_role = 'user'
        AND g.employee_id = actor_id
        AND public.can_operate_shop(g.admin_id, g.shop_id)
      )
    )
  LIMIT 500;
END
$$;
REVOKE ALL ON FUNCTION public.find_visit_ids_by_phone(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.find_visit_ids_by_phone(text) TO authenticated, service_role;