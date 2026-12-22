import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { ARRIVALS_CHANGED, openCustomerInbox, useArrivalCount } from '@/hooks/useArrivalCount';
import { arrivalDraft, toWhatsAppPhone } from '@/lib/arrivalMessage';
import { formatISTDate } from '@/lib/dateUtils';
import { Button } from '@/components/ui/button';
import { PackageCheck, BellRing } from 'lucide-react';
import { toast } from 'sonner';

type Match = {
  id: string; entry_id: string; shop_id: string;
  stock_requirements: { category: string | null; size: string; shop_name: string | null; received_at: string | null } | null;
  goods_damaged_entries: { created_at: string | null; employee_name: string | null } | null;
};
export interface ArrivalReview { candidateId: string; phone: string; shopId: string; text: string }

const draftFor = (m: Match) => arrivalDraft({
  category: m.stock_requirements?.category, size: m.stock_requirements?.size, shop: m.stock_requirements?.shop_name,
});

/** Customers who left without an item that their shop has now received, each with a ready follow-up message. */
export function ArrivalMatches({ onReview }: { onReview: (r: ArrivalReview) => void }) {
  const { adminId } = useAuth();
  const [rows, setRows] = useState<Match[]>([]);
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    if (!adminId) return;
    const { data, error } = await supabase.from('product_arrival_candidates')
      .select('id,entry_id,shop_id,stock_requirements(category,size,shop_name,received_at),goods_damaged_entries(created_at,employee_name)')
      .eq('admin_id', adminId).eq('status', 'review').order('created_at', { ascending: false }).limit(100);
    if (error) toast.error(error.message);
    else setRows((data || []) as unknown as Match[]);
  }, [adminId]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!adminId) return;
    const channel = supabase.channel(`arrival-matches-${adminId}-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'product_arrival_candidates', filter: `admin_id=eq.${adminId}` }, load)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'product_arrival_candidates', filter: `admin_id=eq.${adminId}` }, load)
      .subscribe();
    window.addEventListener(ARRIVALS_CHANGED, load);
    return () => { supabase.removeChannel(channel); window.removeEventListener(ARRIVALS_CHANGED, load); };
  }, [adminId, load]);

  const review = async (m: Match) => {
    setBusy(m.id);
    try {
      const { data, error } = await supabase.from('gd_entry_custom_values')
        .select('value,custom_fields(field_type),custom_field_options(value)').eq('gd_entry_id', m.entry_id);
      if (error) throw error;
      const row = (data || []).find(v => (v.custom_fields as any)?.field_type === 'phone');
      const phone = toWhatsAppPhone(row?.value || (row?.custom_field_options as any)?.value);
      if (!phone) { toast.error('No phone number was saved on this visit, or you are not allowed to see it'); return; }
      onReview({ candidateId: m.id, phone, shopId: m.shop_id, text: draftFor(m) });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not open this customer');
    } finally { setBusy(''); }
  };

  const dismiss = async (m: Match) => {
    setBusy(m.id);
    const { error } = await supabase.from('product_arrival_candidates').update({ status: 'dismissed' }).eq('id', m.id);
    setBusy('');
    if (error) return toast.error(error.message);
    window.dispatchEvent(new Event(ARRIVALS_CHANGED));
    load();
  };

  if (!rows.length) return null;
  return (
    <div className="space-y-2 border-b pb-4">
      <h4 className="flex items-center gap-2 text-sm font-medium">
        <PackageCheck className="h-4 w-4 shrink-0 text-primary" />
        {rows.length} waiting customer{rows.length === 1 ? '' : 's'} — stock has arrived
      </h4>
      <ul className="space-y-2">
        {rows.map(m => (
          <li key={m.id} className="space-y-2 rounded-xl border p-3">
            <div className="min-w-0">
              <p className="break-words text-sm font-semibold">
                {m.stock_requirements?.category || 'Item'} · Size {m.stock_requirements?.size || '—'} · {m.stock_requirements?.shop_name || 'Shop'}
              </p>
              <p className="break-words text-xs text-muted-foreground">
                Visit logged {m.goods_damaged_entries?.created_at ? formatISTDate(m.goods_damaged_entries.created_at) : '—'}
                {m.goods_damaged_entries?.employee_name ? ` by ${m.goods_damaged_entries.employee_name}` : ''}
                {m.stock_requirements?.received_at ? ` · stock received ${formatISTDate(m.stock_requirements.received_at)}` : ''}
              </p>
            </div>
            <p className="whitespace-pre-wrap break-words rounded-lg bg-muted/60 p-2 text-xs">{draftFor(m)}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" className="min-h-11 flex-1" disabled={busy === m.id} onClick={() => review(m)}>Review message</Button>
              <Button size="sm" variant="ghost" className="min-h-11" disabled={busy === m.id} onClick={() => dismiss(m)}>Dismiss</Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Shortcut shown wherever stock is handled: customers are waiting for an item that has arrived. */
export function ArrivalBanner() {
  const count = useArrivalCount();
  if (!count) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 p-3">
      <BellRing className="h-5 w-5 shrink-0 text-primary" />
      <p className="min-w-0 flex-1 break-words text-sm">
        <span className="font-semibold">{count} waiting customer{count === 1 ? '' : 's'}</span> asked for stock that has now arrived. A follow-up message is drafted for each.
      </p>
      <Button size="sm" className="min-h-11" onClick={openCustomerInbox}>Open inbox</Button>
    </div>
  );
}
