DROP POLICY visit_replies_select ON public.visit_replies;
DROP POLICY visit_replies_insert ON public.visit_replies;
CREATE POLICY visit_replies_select ON public.visit_replies FOR SELECT TO authenticated USING (
  public.is_super_admin((select auth.uid()))
  OR (recipient_id = (select auth.uid()) AND admin_id = public.get_user_admin_id_secure((select auth.uid())))
  OR (public.get_user_role_secure((select auth.uid())) = 'admin' AND admin_id = public.get_user_admin_id_secure((select auth.uid())))
);
CREATE POLICY visit_replies_insert ON public.visit_replies FOR INSERT TO authenticated WITH CHECK (
  sender_id = (select auth.uid())
  AND length(btrim(message)) BETWEEN 1 AND 2000
  AND admin_id = public.get_user_admin_id_secure((select auth.uid()))
  AND (public.get_user_role_secure((select auth.uid())) = 'admin' OR recipient_id = (select auth.uid()))
);