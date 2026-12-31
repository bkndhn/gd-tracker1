import { useAuth } from '@/hooks/useAuth';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { fetchCustomValueIndex } from '@/hooks/useEntryCustomValues';
import type { PurchaseSources, VisitDemand } from '@/lib/purchaseHelp';

const DAY = 86_400_000;

/** Real lost-visit demand (category and size per visit, last year) and warehouse shelf stock for the purchase help report. */
export function usePurchaseSources(adminId?: string | null, start?:number) {
  const {user,profile,isManager}=useAuth();
  return useQuery<PurchaseSources>({
    queryKey: ['purchase-sources', adminId, user?.id, start],
    enabled: !!adminId,
    staleTime: 60_000,
    queryFn: async () => {
      const since = new Date(start ?? Date.now() - 365 * DAY).toISOString();
      const entries: { id: string; shop_id: string | null; created_at: string | null; shops: { name: string } | null }[] = [];
      for (let from = 0; from < 10_000; from += 1000) {
        let query = supabase.from('goods_damaged_entries')
          .select('id,shop_id,created_at,shops(name),categories(name),sizes(size),notes').eq('admin_id', adminId!).gte('created_at', since)
          .order('created_at', { ascending: false }).range(from, from + 999);
        if(isManager && profile?.shop_id)query=query.eq('shop_id',profile.shop_id);
        const {data,error}=await query;
        if (error) throw error;
        entries.push(...((data || []) as any));
        if (!data || data.length < 1000) break;
      }
      const stockRes = await supabase.from('stock_items').select('category,size,quantity,warehouse_id').eq('admin_id', adminId!);
      if (stockRes.error) throw stockRes.error;

      const visits: VisitDemand[] = [];
      if (entries.length) {
        const index = await fetchCustomValueIndex(entries.map(e => e.id), adminId);
        const categoryIds = index.fields.filter(f => f.standard_key === 'category' || /category/i.test(f.name)).map(f => f.id);
        const reasonIds=index.fields.filter(f=>/reason/i.test(f.name)).map(f=>f.id);
        const sizeIds = index.fields.filter(f => f.standard_key === 'size' || f.name.trim().toLowerCase() === 'size').map(f => f.id);
        for (const e of entries) {
          const values = index.valuesByEntry[e.id] || {};
          const category = categoryIds.map(id => values[id]).find(Boolean) || (e as any).categories?.name || '';
          const size = sizeIds.map(id => values[id]).find(Boolean) || (e as any).sizes?.size || '';
          if (!category && !size) continue;
          visits.push({ reason:reasonIds.map(id=>values[id]).find(Boolean)||(e as any).notes||'', category, size, shop_id: e.shop_id, shop_name: e.shops?.name ?? null, created_at: e.created_at || since });
        }
      }
      return { visits, stock: stockRes.data || [] };
    },
  });
}
