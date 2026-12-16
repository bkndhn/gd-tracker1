export function canRaiseForShop(role: string | undefined, assignedShop: string | null | undefined, requestedShop: string | null | undefined): boolean {
  if(!requestedShop) return false;
  if(role==='admin' || role==='super_admin') return true;
  return (role==='user' || role==='manager') && !!assignedShop && assignedShop===requestedShop;
}
