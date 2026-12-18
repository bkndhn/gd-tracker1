ALTER TABLE public.stock_requirements
  ADD COLUMN IF NOT EXISTS availability_status text,
  ADD COLUMN IF NOT EXISTS availability_note text,
  ADD COLUMN IF NOT EXISTS availability_by uuid,
  ADD COLUMN IF NOT EXISTS availability_by_name text,
  ADD COLUMN IF NOT EXISTS availability_at timestamptz,
  ADD COLUMN IF NOT EXISTS receipt_condition text,
  ADD COLUMN IF NOT EXISTS receipt_note text,
  ADD COLUMN IF NOT EXISTS receipt_note_by uuid,
  ADD COLUMN IF NOT EXISTS receipt_note_by_name text,
  ADD COLUMN IF NOT EXISTS receipt_note_at timestamptz;

CREATE OR REPLACE FUNCTION public.guard_requirement_feedback()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE actor_role text; actor_name text;
BEGIN
  IF auth.uid() IS NULL OR auth.role() = 'service_role' THEN RETURN NEW; END IF;
  actor_role := public.get_user_role_secure(auth.uid());
  SELECT name INTO actor_name FROM public.profiles WHERE id = auth.uid();

  -- Availability: only the routed warehouse or an admin
  IF NEW.availability_status IS DISTINCT FROM OLD.availability_status
     OR NEW.availability_note IS DISTINCT FROM OLD.availability_note
     OR NEW.availability_by IS DISTINCT FROM OLD.availability_by
     OR NEW.availability_by_name IS DISTINCT FROM OLD.availability_by_name
     OR NEW.availability_at IS DISTINCT FROM OLD.availability_at THEN
    IF NOT public.can_fulfil_category(OLD.admin_id, OLD.shop_id, OLD.category) THEN
      RAISE EXCEPTION 'Only the assigned warehouse or an admin can update availability';
    END IF;
    IF NEW.availability_status IS NULL THEN
      NEW.availability_note := NULL; NEW.availability_by := NULL; NEW.availability_by_name := NULL; NEW.availability_at := NULL;
    ELSE
      IF NEW.availability_status NOT IN ('available','partial','unavailable') THEN RAISE EXCEPTION 'Invalid availability'; END IF;
      IF length(coalesce(NEW.availability_note,'')) > 500 THEN RAISE EXCEPTION 'Availability note is too long'; END IF;
      NEW.availability_note := nullif(btrim(coalesce(NEW.availability_note,'')), '');
      NEW.availability_by := auth.uid(); NEW.availability_by_name := actor_name; NEW.availability_at := now();
    END IF;
  END IF;

  -- Admin undo back to requested clears the receipt update
  IF NEW.status IS DISTINCT FROM OLD.status AND NEW.status = 'requested' THEN
    NEW.receipt_condition := NULL; NEW.receipt_note := NULL; NEW.receipt_note_by := NULL; NEW.receipt_note_by_name := NULL; NEW.receipt_note_at := NULL;
    RETURN NEW;
  END IF;

  -- Receipt update: only after stock is received, by the requester or the shop's manager/admin
  IF NEW.receipt_condition IS DISTINCT FROM OLD.receipt_condition
     OR NEW.receipt_note IS DISTINCT FROM OLD.receipt_note
     OR NEW.receipt_note_by IS DISTINCT FROM OLD.receipt_note_by
     OR NEW.receipt_note_by_name IS DISTINCT FROM OLD.receipt_note_by_name
     OR NEW.receipt_note_at IS DISTINCT FROM OLD.receipt_note_at THEN
    IF OLD.status <> 'received' OR NEW.status <> 'received' THEN
      RAISE EXCEPTION 'Receipt updates are allowed only after stock is received';
    END IF;
    IF actor_role IS NULL OR OLD.admin_id IS DISTINCT FROM public.get_user_admin_id_secure(auth.uid())
       OR NOT (auth.uid() = OLD.requested_by OR (actor_role IN ('admin','manager') AND public.can_operate_shop(OLD.admin_id, OLD.shop_id))) THEN
      RAISE EXCEPTION 'Only the person who requested this stock can update it after receiving';
    END IF;
    IF NEW.receipt_condition IS NULL OR NEW.receipt_condition NOT IN ('good','partial','mismatch','damaged') THEN RAISE EXCEPTION 'Invalid receipt condition'; END IF;
    IF length(coalesce(NEW.receipt_note,'')) > 500 THEN RAISE EXCEPTION 'Receipt note is too long'; END IF;
    NEW.receipt_note := nullif(btrim(coalesce(NEW.receipt_note,'')), '');
    NEW.receipt_note_by := auth.uid(); NEW.receipt_note_by_name := actor_name; NEW.receipt_note_at := now();
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.guard_requirement_feedback() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_requirement_feedback_trg ON public.stock_requirements;
CREATE TRIGGER guard_requirement_feedback_trg BEFORE UPDATE ON public.stock_requirements
  FOR EACH ROW EXECUTE FUNCTION public.guard_requirement_feedback();

-- Private replies from an admin to the person who logged a visit
CREATE TABLE public.visit_replies (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  admin_id uuid NOT NULL,
  entry_id uuid NOT NULL REFERENCES public.goods_damaged_entries(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL,
  sender_id uuid NOT NULL,
  sender_name text,
  sender_role text,
  message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.visit_replies TO authenticated;
GRANT ALL ON public.visit_replies TO service_role;
ALTER TABLE public.visit_replies ENABLE ROW LEVEL SECURITY;

CREATE POLICY visit_replies_select ON public.visit_replies FOR SELECT TO authenticated USING (
  public.is_super_admin(auth.uid())
  OR (recipient_id = auth.uid() AND admin_id = public.get_user_admin_id_secure(auth.uid()))
  OR (public.get_user_role_secure(auth.uid()) = 'admin' AND admin_id = public.get_user_admin_id_secure(auth.uid()))
);
CREATE POLICY visit_replies_insert ON public.visit_replies FOR INSERT TO authenticated WITH CHECK (
  sender_id = auth.uid()
  AND length(btrim(message)) BETWEEN 1 AND 2000
  AND admin_id = public.get_user_admin_id_secure(auth.uid())
  AND (public.get_user_role_secure(auth.uid()) = 'admin' OR recipient_id = auth.uid())
);

CREATE OR REPLACE FUNCTION public.guard_visit_reply()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_admin uuid; v_employee uuid;
BEGIN
  SELECT e.admin_id, e.employee_id INTO v_admin, v_employee FROM public.goods_damaged_entries e WHERE e.id = NEW.entry_id;
  IF NOT FOUND OR v_admin IS DISTINCT FROM NEW.admin_id THEN RAISE EXCEPTION 'Visit belongs to another business'; END IF;
  IF v_employee IS NULL OR v_employee IS DISTINCT FROM NEW.recipient_id THEN RAISE EXCEPTION 'Replies go only to the person who logged the visit'; END IF;
  IF auth.uid() IS NOT NULL AND auth.role() IS DISTINCT FROM 'service_role' THEN
    NEW.sender_id := auth.uid();
    SELECT name INTO NEW.sender_name FROM public.profiles WHERE id = auth.uid();
    NEW.sender_role := public.get_user_role_secure(auth.uid());
  END IF;
  NEW.message := btrim(NEW.message);
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.guard_visit_reply() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER guard_visit_reply_trg BEFORE INSERT ON public.visit_replies
  FOR EACH ROW EXECUTE FUNCTION public.guard_visit_reply();
CREATE TRIGGER update_visit_replies_updated_at BEFORE UPDATE ON public.visit_replies
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE INDEX visit_replies_entry_idx ON public.visit_replies (entry_id, created_at);
CREATE INDEX visit_replies_recipient_idx ON public.visit_replies (recipient_id, created_at DESC);

ALTER PUBLICATION supabase_realtime ADD TABLE public.visit_replies;