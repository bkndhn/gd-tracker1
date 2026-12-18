export function canRaiseForShop(role: string | undefined, assignedShop: string | null | undefined, requestedShop: string | null | undefined): boolean {
  if(!requestedShop) return false;
  if(role==='admin' || role==='super_admin') return true;
  return (role==='user' || role==='manager') && !!assignedShop && assignedShop===requestedShop;
}

type ReqLike = { status: string; requested_by: string; shop_id: string | null };
type Actor = { id?: string | null; role?: string | null; shopId?: string | null };

/** After stock is received, only the person who asked for it, their shop manager or an admin may add the receipt update. */
export function canAddReceiptUpdate(req: ReqLike, actor: Actor): boolean {
  if (req.status !== 'received' || !actor.id) return false;
  if (actor.role === 'admin' || actor.role === 'super_admin') return true;
  if (req.requested_by === actor.id) return true;
  return actor.role === 'manager' && !!actor.shopId && actor.shopId === req.shop_id;
}

/** Availability can be changed while a request is still open, and only by someone allowed to fulfil it. */
export function canSetAvailability(req: Pick<ReqLike, 'status'>, mayFulfil: boolean): boolean {
  return mayFulfil && (req.status === 'requested' || req.status === 'packed');
}
