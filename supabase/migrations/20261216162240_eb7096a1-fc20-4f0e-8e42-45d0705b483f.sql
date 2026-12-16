CREATE OR REPLACE FUNCTION public.guard_operational_metadata() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE actor_role text; BEGIN
IF TG_TABLE_NAME='goods_damaged_entries' THEN
 IF NEW.category_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.categories c WHERE c.id=NEW.category_id AND c.admin_id=NEW.admin_id AND c.deleted_at IS NULL) THEN RAISE EXCEPTION 'Category belongs to another business'; END IF;
 IF NEW.size_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.sizes s WHERE s.id=NEW.size_id AND s.admin_id=NEW.admin_id AND s.deleted_at IS NULL) THEN RAISE EXCEPTION 'Size belongs to another business'; END IF;
 IF NEW.customer_type_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.customer_types c WHERE c.id=NEW.customer_type_id AND c.admin_id=NEW.admin_id AND c.deleted_at IS NULL) THEN RAISE EXCEPTION 'Customer type belongs to another business'; END IF;
ELSIF TG_TABLE_NAME='team_messages' THEN
 IF NOT EXISTS(SELECT 1 FROM public.shops s WHERE s.id=NEW.shop_id AND s.admin_id=NEW.admin_id AND s.deleted_at IS NULL) THEN RAISE EXCEPTION 'Chat shop belongs to another business'; END IF;
 IF auth.uid() IS NOT NULL AND auth.role() IS DISTINCT FROM 'service_role' THEN SELECT name INTO NEW.sender_name FROM public.profiles WHERE id=auth.uid(); NEW.sender_id:=auth.uid(); NEW.sender_role:=public.get_user_role_secure(auth.uid()); END IF;
ELSIF TG_TABLE_NAME='wa_contacts' THEN
 IF NEW.profile_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=NEW.profile_id AND (p.admin_id=NEW.admin_id OR p.id=NEW.admin_id) AND p.deleted_at IS NULL) THEN RAISE EXCEPTION 'Staff link belongs to another business'; END IF;
ELSIF TG_TABLE_NAME='stock_requirements' AND TG_OP='UPDATE' AND auth.uid() IS NOT NULL AND auth.role() IS DISTINCT FROM 'service_role' THEN
 actor_role:=public.get_user_role_secure(auth.uid());
 IF NOT public.can_fulfil_category(OLD.admin_id,OLD.shop_id,OLD.category) AND (NEW.packed_by IS DISTINCT FROM OLD.packed_by OR NEW.packed_by_name IS DISTINCT FROM OLD.packed_by_name OR NEW.packed_at IS DISTINCT FROM OLD.packed_at OR NEW.packed_qty IS DISTINCT FROM OLD.packed_qty OR NEW.packed_note IS DISTINCT FROM OLD.packed_note OR NEW.moved_by IS DISTINCT FROM OLD.moved_by OR NEW.moved_by_name IS DISTINCT FROM OLD.moved_by_name OR NEW.moved_at IS DISTINCT FROM OLD.moved_at OR NEW.moved_note IS DISTINCT FROM OLD.moved_note OR NEW.rejected_by IS DISTINCT FROM OLD.rejected_by OR NEW.rejected_at IS DISTINCT FROM OLD.rejected_at OR NEW.reject_reason IS DISTINCT FROM OLD.reject_reason) THEN RAISE EXCEPTION 'Fulfilment metadata permission denied'; END IF;
 IF NEW.status IS DISTINCT FROM OLD.status THEN
  IF NEW.status='packed' THEN NEW.packed_by:=auth.uid(); SELECT name INTO NEW.packed_by_name FROM public.profiles WHERE id=auth.uid(); NEW.packed_at:=now();
  ELSIF NEW.status='moved' THEN NEW.moved_by:=auth.uid(); SELECT name INTO NEW.moved_by_name FROM public.profiles WHERE id=auth.uid(); NEW.moved_at:=now();
  ELSIF NEW.status='received' THEN NEW.received_by:=auth.uid(); SELECT name INTO NEW.received_by_name FROM public.profiles WHERE id=auth.uid(); NEW.received_at:=now();
  ELSIF NEW.status='rejected' THEN NEW.rejected_by:=auth.uid(); SELECT name INTO NEW.rejected_by_name FROM public.profiles WHERE id=auth.uid(); NEW.rejected_at:=now(); END IF;
 END IF;
END IF; RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.guard_operational_metadata() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER guard_visit_metadata BEFORE INSERT OR UPDATE ON public.goods_damaged_entries FOR EACH ROW EXECUTE FUNCTION public.guard_operational_metadata();
CREATE TRIGGER guard_chat_metadata BEFORE INSERT ON public.team_messages FOR EACH ROW EXECUTE FUNCTION public.guard_operational_metadata();
CREATE TRIGGER guard_intake_staff BEFORE INSERT OR UPDATE ON public.wa_contacts FOR EACH ROW EXECUTE FUNCTION public.guard_operational_metadata();
CREATE TRIGGER guard_fulfilment_metadata BEFORE UPDATE ON public.stock_requirements FOR EACH ROW EXECUTE FUNCTION public.guard_operational_metadata();
ALTER POLICY entry_evidence_select ON public.entry_evidence USING (EXISTS(SELECT 1 FROM public.goods_damaged_entries g WHERE g.id=entry_id AND g.admin_id=entry_evidence.admin_id));
ALTER POLICY entry_evidence_update ON public.entry_evidence USING (EXISTS(SELECT 1 FROM public.goods_damaged_entries g WHERE g.id=entry_id AND g.admin_id=entry_evidence.admin_id)) WITH CHECK (EXISTS(SELECT 1 FROM public.goods_damaged_entries g WHERE g.id=entry_id AND g.admin_id=entry_evidence.admin_id));
ALTER POLICY entry_evidence_delete ON public.entry_evidence USING (EXISTS(SELECT 1 FROM public.goods_damaged_entries g WHERE g.id=entry_id AND g.admin_id=entry_evidence.admin_id));
ALTER POLICY lsi_evidence_select ON storage.objects USING (bucket_id='lsi-evidence' AND public.can_access_gd_storage_path('gd-entry-images',name));
ALTER POLICY lsi_evidence_insert ON storage.objects WITH CHECK (bucket_id='lsi-evidence' AND public.can_access_gd_storage_path('gd-entry-images',name));
ALTER POLICY lsi_evidence_update ON storage.objects USING (bucket_id='lsi-evidence' AND public.can_access_gd_storage_path('gd-entry-images',name)) WITH CHECK (bucket_id='lsi-evidence' AND public.can_access_gd_storage_path('gd-entry-images',name));
ALTER POLICY lsi_evidence_delete ON storage.objects USING (bucket_id='lsi-evidence' AND public.can_access_gd_storage_path('gd-entry-images',name));