import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
export const OPTION_LINKS_CHANGED='option-shop-links-changed';
export function useOptionShopLinks(adminId?:string | null) {
  const client=useQueryClient();
  useEffect(()=>{ const reload=()=>{void client.invalidateQueries({queryKey:['option-shop-links']});}; window.addEventListener(OPTION_LINKS_CHANGED,reload);return()=>window.removeEventListener(OPTION_LINKS_CHANGED,reload); },[client]);
  return useQuery({queryKey:['option-shop-links',adminId],enabled:!!adminId,staleTime:60000,queryFn:async()=>{
    const {data,error}=await supabase.from('option_shop_links').select('id,shop_id,custom_field_option_id').eq('admin_id',adminId!);
    if(error)throw error;return data||[];
  }});
}
