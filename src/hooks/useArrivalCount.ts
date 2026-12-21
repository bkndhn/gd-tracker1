import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';

export const ARRIVALS_CHANGED = 'arrival-candidates-changed';
export const OPEN_CUSTOMER_INBOX = 'open-customer-inbox';
export const openCustomerInbox = () => window.dispatchEvent(new Event(OPEN_CUSTOMER_INBOX));

/** How many waiting customers have stock that arrived and are still to be reviewed (only shops the user may see). */
export function useArrivalCount() {
  const { profile, adminId } = useAuth();
  const [count, setCount] = useState(0);
  const allowed = !!adminId && !!profile && profile.role !== 'warehouse' && profile.role !== 'super_admin';
  const load = useCallback(async () => {
    if (!allowed) { setCount(0); return; }
    const { count: n, error } = await supabase.from('product_arrival_candidates')
      .select('id', { count: 'exact', head: true }).eq('admin_id', adminId!).eq('status', 'review');
    if (!error) setCount(n || 0);
  }, [allowed, adminId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!allowed) return;
    const channel = supabase.channel(`arrival-count-${adminId}-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'product_arrival_candidates', filter: `admin_id=eq.${adminId}` }, load)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'product_arrival_candidates', filter: `admin_id=eq.${adminId}` }, load)
      .subscribe();
    window.addEventListener(ARRIVALS_CHANGED, load);
    return () => { supabase.removeChannel(channel); window.removeEventListener(ARRIVALS_CHANGED, load); };
  }, [allowed, adminId, load]);
  return count;
}
