ALTER TABLE public.warehouse_category_routes ADD COLUMN deleted_at timestamptz;
ALTER TABLE public.customer_conversations ADD COLUMN consent_recorded_by uuid, ADD COLUMN consent_recorded_at timestamptz;
CREATE TABLE public.whatsapp_channels (admin_id uuid PRIMARY KEY REFERENCES public.profiles(id), phone_number_id text NOT NULL UNIQUE, display_phone text NOT NULL, deleted_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT,INSERT,UPDATE ON public.whatsapp_channels TO authenticated; GRANT ALL ON public.whatsapp_channels TO service_role;
ALTER TABLE public.whatsapp_channels ENABLE ROW LEVEL SECURITY;
CREATE POLICY channel_read ON public.whatsapp_channels FOR SELECT TO authenticated USING (admin_id=public.get_user_admin_id_secure(auth.uid()) AND deleted_at IS NULL);
CREATE POLICY channel_create ON public.whatsapp_channels FOR INSERT TO authenticated WITH CHECK (admin_id=auth.uid() AND public.get_user_role_secure(auth.uid())='admin');
CREATE POLICY channel_update ON public.whatsapp_channels FOR UPDATE TO authenticated USING (admin_id=auth.uid() AND public.get_user_role_secure(auth.uid())='admin') WITH CHECK (admin_id=auth.uid() AND public.get_user_role_secure(auth.uid())='admin');
CREATE TRIGGER channels_updated BEFORE UPDATE ON public.whatsapp_channels FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
GRANT INSERT ON public.customer_messages TO authenticated;
CREATE POLICY customer_messages_draft ON public.customer_messages FOR INSERT TO authenticated WITH CHECK (direction='outbound' AND delivery_status='draft' AND provider_message_id IS NULL AND sender_id=auth.uid() AND length(btrim(body)) BETWEEN 1 AND 4096 AND public.can_operate_shop(admin_id,shop_id) AND EXISTS(SELECT 1 FROM public.customer_conversations c WHERE c.id=conversation_id AND c.admin_id=customer_messages.admin_id AND c.shop_id=customer_messages.shop_id));
CREATE OR REPLACE FUNCTION public.guard_customer_record() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN
IF TG_OP='UPDATE' AND (NEW.admin_id IS DISTINCT FROM OLD.admin_id OR NEW.shop_id IS DISTINCT FROM OLD.shop_id) THEN RAISE EXCEPTION 'Record ownership is immutable'; END IF;
IF NOT EXISTS(SELECT 1 FROM public.shops s WHERE s.id=NEW.shop_id AND s.admin_id=NEW.admin_id AND s.deleted_at IS NULL) THEN RAISE EXCEPTION 'Wrong business shop'; END IF;
IF TG_TABLE_NAME='customer_conversations' THEN
 IF NEW.phone !~ '^[1-9][0-9]{9,14}$' OR length(COALESCE(NEW.customer_name,''))>200 THEN RAISE EXCEPTION 'Invalid customer details'; END IF;
 IF TG_OP='UPDATE' AND NEW.phone IS DISTINCT FROM OLD.phone THEN RAISE EXCEPTION 'Conversation recipient cannot be changed'; END IF;
 IF auth.uid() IS NOT NULL AND (TG_OP='INSERT' OR NEW.opted_in IS DISTINCT FROM OLD.opted_in) THEN NEW.consent_recorded_by:=auth.uid(); NEW.consent_recorded_at:=now(); END IF;
ELSIF TG_TABLE_NAME='customer_messages' THEN
 IF NOT EXISTS(SELECT 1 FROM public.customer_conversations c WHERE c.id=NEW.conversation_id AND c.admin_id=NEW.admin_id AND c.shop_id=NEW.shop_id AND c.deleted_at IS NULL) THEN RAISE EXCEPTION 'Wrong conversation'; END IF;
 IF auth.role() IS DISTINCT FROM 'service_role' AND (NEW.direction<>'outbound' OR NEW.delivery_status<>'draft' OR NEW.provider_message_id IS NOT NULL OR NEW.sender_id IS DISTINCT FROM auth.uid()) THEN RAISE EXCEPTION 'Only own outbound drafts allowed'; END IF;
ELSIF TG_TABLE_NAME='product_arrival_candidates' THEN
 IF TG_OP='UPDATE' AND (NEW.requirement_id IS DISTINCT FROM OLD.requirement_id OR NEW.entry_id IS DISTINCT FROM OLD.entry_id) THEN RAISE EXCEPTION 'Arrival matches cannot be reassigned'; END IF;
 IF auth.role() IS DISTINCT FROM 'service_role' AND NEW.status NOT IN ('review','dismissed') THEN RAISE EXCEPTION 'Only review/dismiss is available before sending'; END IF;
 IF auth.uid() IS NOT NULL THEN NEW.reviewed_by:=auth.uid(); END IF;
END IF; RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.guard_customer_record() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER guard_conversations BEFORE INSERT OR UPDATE ON public.customer_conversations FOR EACH ROW EXECUTE FUNCTION public.guard_customer_record();
CREATE TRIGGER guard_customer_messages BEFORE INSERT OR UPDATE ON public.customer_messages FOR EACH ROW EXECUTE FUNCTION public.guard_customer_record();
CREATE TRIGGER guard_arrival_candidates BEFORE INSERT OR UPDATE ON public.product_arrival_candidates FOR EACH ROW EXECUTE FUNCTION public.guard_customer_record();
DO $$ DECLARE d text; BEGIN SELECT pg_get_functiondef('public.can_fulfil_category(uuid,uuid,text)'::regprocedure) INTO d; EXECUTE replace(d,'w.admin_id=_admin_id','w.deleted_at IS NULL AND w.admin_id=_admin_id'); SELECT pg_get_functiondef('public.inspect_staff_permissions(uuid,uuid,text)'::regprocedure) INTO d; EXECUTE replace(d,'w.warehouse_id=p.id','w.deleted_at IS NULL AND w.warehouse_id=p.id'); END $$;
CREATE OR REPLACE FUNCTION public.can_access_gd_storage_path(_bucket_id text,_object_name text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
SELECT public.get_user_role_secure(auth.uid()) IS NOT NULL AND _bucket_id IN ('gd-entry-images','gd-voice-notes') AND EXISTS(SELECT 1 FROM public.goods_damaged_entries g WHERE (storage.foldername(_object_name))[1]=g.admin_id::text AND (storage.foldername(_object_name))[2]=g.id::text AND (public.is_super_admin(auth.uid()) OR (g.admin_id=public.get_user_admin_id_secure(auth.uid()) AND (public.get_user_role_secure(auth.uid())='admin' OR (public.get_user_role_secure(auth.uid())='manager' AND g.shop_id=public.get_user_shop_id_secure(auth.uid())) OR (public.get_user_role_secure(auth.uid())='user' AND g.employee_id=auth.uid() AND g.shop_id=public.get_user_shop_id_secure(auth.uid())))))) $$;