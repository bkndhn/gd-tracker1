CREATE TABLE public.warehouse_stock_moves(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),admin_id uuid NOT NULL,warehouse_id uuid NOT NULL REFERENCES public.warehouses(id),requirement_id uuid NOT NULL REFERENCES public.stock_requirements(id),stock_item_id uuid NOT NULL,quantity integer NOT NULL,reverted_at timestamptz,created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON public.warehouse_stock_moves TO authenticated;GRANT ALL ON public.warehouse_stock_moves TO service_role;
ALTER TABLE public.warehouse_stock_moves ENABLE ROW LEVEL SECURITY;
CREATE POLICY warehouse_stock_moves_read ON public.warehouse_stock_moves FOR SELECT TO authenticated USING(admin_id=public.get_user_admin_id_secure((SELECT auth.uid())) AND (public.get_user_role_secure((SELECT auth.uid()))='admin' OR public.warehouse_access(warehouse_id,true)));
CREATE POLICY password_change_gate ON public.warehouse_stock_moves AS RESTRICTIVE FOR ALL TO authenticated USING(NOT(SELECT private.password_change_pending()));
CREATE INDEX warehouse_moves_admin_idx ON public.warehouse_stock_moves(admin_id);
CREATE INDEX warehouse_moves_warehouse_idx ON public.warehouse_stock_moves(warehouse_id);
CREATE INDEX warehouse_moves_request_idx ON public.warehouse_stock_moves(requirement_id);
CREATE INDEX warehouse_moves_item_idx ON public.warehouse_stock_moves(stock_item_id);
CREATE OR REPLACE FUNCTION public.apply_request_stock_move() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='public' AS $$
DECLARE remaining integer; take integer; item record; actor_name text;
BEGIN
 IF NEW.warehouse_id IS NULL OR NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NEW; END IF;
 SELECT name INTO actor_name FROM public.profiles WHERE id=auth.uid();
 IF NEW.status='packed' THEN
  remaining:=COALESCE(NEW.packed_qty,NEW.quantity);
  IF remaining<1 OR remaining>NEW.quantity THEN RAISE EXCEPTION 'Packed quantity must be between one and the requested quantity'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('warehouse_stock:'||NEW.warehouse_id::text||':'||lower(trim(NEW.category))||':'||lower(trim(NEW.size)),0));
  FOR item IN SELECT id,quantity FROM public.stock_items WHERE warehouse_id=NEW.warehouse_id AND lower(trim(category))=lower(trim(NEW.category)) AND lower(trim(size))=lower(trim(NEW.size)) AND quantity>0 ORDER BY created_at,id FOR UPDATE LOOP
   take:=LEAST(item.quantity,remaining);
   UPDATE public.stock_items SET quantity=quantity-take,updated_by_name=actor_name,updated_at=now() WHERE id=item.id;
   INSERT INTO public.warehouse_stock_moves(admin_id,warehouse_id,requirement_id,stock_item_id,quantity) VALUES(NEW.admin_id,NEW.warehouse_id,NEW.id,item.id,take);
   remaining:=remaining-take;EXIT WHEN remaining=0;
  END LOOP;
  IF remaining>0 THEN RAISE EXCEPTION 'This warehouse does not hold enough stock. Update availability or pack a smaller quantity.'; END IF;
 ELSIF NEW.status='requested' THEN
  FOR item IN SELECT id,stock_item_id,quantity FROM public.warehouse_stock_moves WHERE requirement_id=NEW.id AND reverted_at IS NULL FOR UPDATE LOOP
   UPDATE public.stock_items SET quantity=quantity+item.quantity,updated_by_name=actor_name,updated_at=now() WHERE id=item.stock_item_id;
   IF NOT FOUND THEN RAISE EXCEPTION 'Cannot undo: an allocated stock item was removed'; END IF;
   UPDATE public.warehouse_stock_moves SET reverted_at=now() WHERE id=item.id;
  END LOOP;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.apply_request_stock_move() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER apply_request_stock_move_trg AFTER UPDATE OF status ON public.stock_requirements FOR EACH ROW EXECUTE FUNCTION public.apply_request_stock_move();