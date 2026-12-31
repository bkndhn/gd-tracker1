import { DemandEvidenceReport } from './DemandEvidenceReport';
import { useWarehouses } from '@/hooks/useWarehouses';
import { Select,SelectTrigger,SelectContent,SelectItem,SelectValue } from '@/components/ui/select';
import { ReportPeriodPicker } from '@/components/ReportPeriodPicker';
import { reportPeriod } from '@/lib/reportPeriod';
import { useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { usePurchaseSources } from '@/hooks/usePurchaseSources';
import type { StockRequirement } from '@/hooks/useRequirements';
import { buildPurchaseHelpTable, buildPurchaseNeeds, buildSupplierOrderMessage, countArrivedSince, type NeedPriority } from '@/lib/purchaseHelp';
import { exportTableToCSV, exportTableToExcel, exportTableToPDF } from '@/lib/insightExports';
import { ArrivalBanner } from '@/components/chat/ArrivalMatches';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ShoppingCart, Sparkles, FileSpreadsheet, FileText, Download, ClipboardCopy } from 'lucide-react';
import { formatISTDate } from '@/lib/dateUtils';
import { toast } from 'sonner';

const TONE: Record<NeedPriority, string> = {
  high: 'bg-destructive text-destructive-foreground',
  medium: 'bg-amber-500 text-white',
  low: 'bg-muted text-muted-foreground',
};
const PERIODS = [7, 30, 90];

/** Buying list from shop requests that were not supplied, customers who left without the item, and warehouse stock. */
export function PurchaseHelpReport({ rows }: { rows: StockRequirement[] }) {
  const { adminId } = useAuth();
  const warehouses=useWarehouses();
  const [warehouseId,setWarehouseId]=useState('all');
  const [days, setDays] = useState(30);
  const [from,setFrom] = useState('');
  const [to,setTo] = useState('');
  const period = reportPeriod(days, from, to);
  const sources = usePurchaseSources(adminId,from?Date.parse(`${from}T00:00:00+05:30`):undefined);
  const scopedRows=useMemo(()=>warehouseId==='all'?rows:rows.filter(r=>r.warehouse_id===warehouseId),[rows,warehouseId]);
  const scopedSources=useMemo(()=>warehouseId==='all'?sources.data||{}:{stock:sources.data?.stock?.filter(s=>s.warehouse_id===warehouseId)||[],visits:sources.data?.visits?.filter(v=>warehouses.data?.shops.some(s=>s.warehouse_id===warehouseId&&s.shop_id===v.shop_id)&&warehouses.data?.categories.some(c=>c.warehouse_id===warehouseId&&c.category.trim().toLowerCase()===v.category.trim().toLowerCase()))||[]},[warehouseId,sources.data,warehouses.data]);
  const [ai, setAi] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const needs = useMemo(() => buildPurchaseNeeds(scopedRows, period.days, period.end, scopedSources, period.start), [scopedRows, days, from, to, scopedSources]);
  const arrived = useMemo(() => countArrivedSince(scopedRows, period.days, period.end, scopedSources.visits || [], period.start), [scopedRows, days, from, to, scopedSources]);
  const totalShort = needs.reduce((a, n) => a + n.shortQty, 0);
  const totalUnmet = needs.reduce((a, n) => a + n.unmetVisits, 0);
  const totalSuggested = needs.reduce((a, n) => a + n.suggestedQty, 0);
  const table = () => ({...buildPurchaseHelpTable(needs, period.days), subtitle: `${period.label} · current shelf stock · ${needs.length} items`});
  const supplierOrder = useMemo(() => buildSupplierOrderMessage(needs), [needs]);
  const copySupplierOrder = async () => {
    try {
      await navigator.clipboard.writeText(supplierOrder);
      toast.success('Supplier order copied — paste it into a message to your supplier');
    } catch {
      toast.error('Could not copy. Use Excel or PDF instead.');
    }
  };

  const askAi = async () => {
    setAiBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke('gd-ai-insights', {
        body: {
          mode: 'summary', context: 'purchase',
          data: {
            period_days: period.days, period: period.label, warehouse: warehouses.data?.warehouses.find(w=>w.id===warehouseId)?.name||'Permitted warehouses', customers_with_stock_since: arrived,
            items: needs.slice(0, 40).map(({ key, lastAskedAt, weeklyRate, ...n }) => ({ ...n, per_week: Number(weeklyRate.toFixed(1)) })),
          },
        },
      });
      if (error) throw error;
      if ((data as any)?.error) throw new Error((data as any).error);
      setAi((data as any)?.text || 'No answer came back. Please try again.');
    } catch (e: any) {
      toast.error(e?.message || 'AI advice is not available right now');
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base"><ShoppingCart className="h-5 w-5 text-primary" /> Purchase help</CardTitle>
        <CardDescription>What to buy, from three things: stock shops asked for but did not get, customers who left without the item, and what the warehouse holds now.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Select value={warehouseId} onValueChange={v=>{setWarehouseId(v);setAi('');}}><SelectTrigger aria-label="Purchase report warehouse"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="all">All permitted warehouses</SelectItem>{warehouses.data?.warehouses.map(w=><SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>)}</SelectContent></Select>
        <ReportPeriodPicker days={days} from={from} to={to} onChange={(d,f,t)=>{setDays(d);setFrom(f);setTo(t);setAi('');}} />
        <p className="text-xs text-muted-foreground">Demand period: {period.label}. Warehouse quantities are current, not historical.</p>

        {sources.isLoading && <p className="text-xs text-muted-foreground">Loading customer visits and warehouse stock…</p>}
        {sources.isError && <p role="alert" className="text-xs text-destructive">Customer visits and warehouse stock could not be loaded — this list shows shop requests only.</p>}

        <ArrivalBanner />
        <DemandEvidenceReport visits={scopedSources.visits||[]} stock={scopedSources.stock||[]} rows={scopedRows} period={period} />

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-xl border bg-primary/5 p-3"><p className="text-xs text-muted-foreground">Items to buy</p><p className="text-xl font-bold">{needs.length}</p></div>
          <div className="rounded-xl border bg-destructive/5 p-3"><p className="text-xs text-muted-foreground">Not supplied</p><p className="text-xl font-bold text-destructive">{totalShort}</p></div>
          <div className="rounded-xl border bg-amber-500/10 p-3"><p className="text-xs text-muted-foreground">Customers left</p><p className="text-xl font-bold">{totalUnmet}</p></div>
          <div className="rounded-xl border bg-accent/30 p-3"><p className="text-xs text-muted-foreground">Suggested order</p><p className="text-xl font-bold">{totalSuggested}</p></div>
        </div>

        {needs.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Nothing was left unsupplied and no customer left for a missing item in {period.label.toLowerCase()}.</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              <Button className="min-h-11 gap-1.5" disabled={aiBusy} onClick={askAi}><Sparkles className="h-4 w-4" /> {aiBusy ? 'Thinking…' : 'AI buying advice'}</Button>
              {supplierOrder && <Button variant="outline" className="min-h-11 gap-1.5" onClick={copySupplierOrder}><ClipboardCopy className="h-4 w-4" /> Copy supplier order</Button>}
              <Button variant="outline" className="min-h-11 gap-1.5" onClick={() => exportTableToExcel(table())}><FileSpreadsheet className="h-4 w-4" /> Excel</Button>
              <Button variant="outline" className="min-h-11 gap-1.5" onClick={() => exportTableToPDF(table())}><FileText className="h-4 w-4" /> PDF</Button>
              <Button variant="outline" className="min-h-11 gap-1.5" onClick={() => exportTableToCSV(table())}><Download className="h-4 w-4" /> CSV</Button>
            </div>
            {ai && (
              <div className="rounded-xl border border-primary/30 bg-primary/5 p-3">
                <p className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-primary"><Sparkles className="h-4 w-4" /> AI buying advice</p>
                <p className="whitespace-pre-wrap break-words text-sm">{ai}</p>
              </div>
            )}
            <ul className="space-y-2">
              {needs.map(n => (
                <li key={n.key} className="rounded-xl border p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-words font-semibold">{n.category} · Size {n.size}</p>
                      <p className="break-words text-xs text-muted-foreground">
                        {n.requests ? `${n.requests} shop request${n.requests === 1 ? '' : 's'}` : 'No shop request yet'} · {n.shops.join(', ') || 'Shop'} · last asked {formatISTDate(n.lastAskedAt)}
                      </p>
                    </div>
                    <Badge className={`shrink-0 capitalize ${TONE[n.priority]}`}>{n.priority}</Badge>
                  </div>
                  <div className="mt-2 grid grid-cols-4 gap-1.5 text-center text-[11px] leading-tight">
                    <div className="rounded-lg bg-destructive/10 p-2"><p className="text-muted-foreground">Not supplied</p><p className="text-base font-bold tabular-nums text-destructive">{n.shortQty}</p></div>
                    <div className="rounded-lg bg-amber-500/10 p-2"><p className="text-muted-foreground">Customers left</p><p className="text-base font-bold tabular-nums">{n.unmetVisits}</p></div>
                    <div className="rounded-lg bg-muted/50 p-2"><p className="text-muted-foreground">In warehouse</p><p className="text-base font-bold tabular-nums">{n.onHand}</p></div>
                    <div className="rounded-lg bg-primary/10 p-2"><p className="text-muted-foreground">Order</p><p className="text-base font-bold tabular-nums text-primary">{n.suggestedQty}</p></div>
                  </div>
                  {n.coveredVisits > 0 && <p className="mt-2 break-words text-xs text-muted-foreground">{n.coveredVisits} more customer{n.coveredVisits === 1 ? '' : 's'} asked before the shop received this item — follow up instead of buying.</p>}
                  {n.reasons.length > 0 && <p className="mt-2 break-words text-xs text-muted-foreground">Warehouse note: {n.reasons.join(' · ')}</p>}
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">Order = not supplied + customers who left and still have no stock at their shop + one more week at the same pace − what the warehouse holds. "Partly available" requests count as half until they are packed.</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
