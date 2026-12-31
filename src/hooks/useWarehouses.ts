import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
export const WAREHOUSES_CHANGED='warehouses-changed';
export function useWarehouses(){
 const {adminId,user}=useAuth();const client=useQueryClient();
 useEffect(()=>{const fn=()=>{void client.invalidateQueries({queryKey:['warehouses']});};window.addEventListener(WAREHOUSES_CHANGED,fn);return()=>window.removeEventListener(WAREHOUSES_CHANGED,fn);},[client]);
 return useQuery({queryKey:['warehouses',adminId,user?.id],enabled:!!adminId&&!!user,staleTime:60000,queryFn:async()=>{
  const [w,m,s,c]=await Promise.all([
   supabase.from('warehouses').select('*').eq('admin_id',adminId!).is('deleted_at',null).order('name'),
   supabase.from('warehouse_members').select('*').eq('admin_id',adminId!).is('deleted_at',null),
   supabase.from('warehouse_shops').select('*').eq('admin_id',adminId!).is('deleted_at',null),
   supabase.from('warehouse_categories').select('*').eq('admin_id',adminId!).is('deleted_at',null)]);
  if(w.error||m.error||s.error||c.error)throw w.error||m.error||s.error||c.error;
  return {warehouses:w.data||[],members:m.data||[],shops:s.data||[],categories:c.data||[]};
 }});
}
