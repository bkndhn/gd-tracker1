import { useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import type { StockRequirement } from '@/hooks/useRequirements';
import { buildPurchaseHelpTable, buildPurchaseNeeds, type NeedPriority } from '@/lib/purchaseHelp';
import { exportTableToCSV, exportTableToExcel, exportTableToPDF } from '@/lib/insightExports';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ShoppingCart, Sparkles, FileSpreadsheet, FileText, Download } from 'lucide-react';
import { formatISTDate } from '@/lib/dateUtils';
import { toast } from 'sonner';

const TONE: Record<NeedPriority, string> = {
  high: 'bg-destructive text-destructive-foreground',
  medium: 'bg-amber-500 text-white',
  low: 'bg-muted text-muted-foreground',
};
const PERIODS = [7, 30, 90];

/** What shops asked for but the warehouse could not give — a buying list with an optional AI summary. */
export function PurchaseHelpReport({ rows }: { rows: StockRequirement[] }) {
  const [days, setDays] = useState(30);
  const [ai, setAi] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const needs = useMemo(() => buildPurchaseNeeds(rows, days), [rows, days]);
  const totalShort = needs.reduce((a, n) => a + n.shortQty, 0);
  const totalSuggested = needs.reduce((a, n) => a + n.suggestedQty, 0);
  const table = () => buildPurchaseHelpTable(needs, days);

  const askAi = async () => {
    setAiBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke('gd-ai-insights', {
        body: {
          mode: 'summary', context: 'purchase',
          data: { period_days: days, items: needs.slice(0, 40).map(({ key, lastAskedAt, weeklyRate, ...n }) => ({ ...n, per_week: Number(weeklyRate.toFixed(1)) })) },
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
        <CardDescription>Stock that shops asked for but the warehouse could not supply — rejected, marked not available, or packed short.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          {PERIODS.map(d => (
            <Button key={d} size="sm" variant={days === d ? 'default' : 'outline'} className="min-h-11 rounded-full px-4" onClick={() => { setDays(d); setAi(''); }}>
              {d} days
            </Button>
          ))}
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-xl border bg-primary/5 p-3"><p className="text-xs text-muted-foreground">Items to buy</p><p className="text-xl font-bold">{needs.length}</p></div>
          <div className="rounded-xl border bg-destructive/5 p-3"><p className="text-xs text-muted-foreground">Not supplied</p><p className="text-xl font-bold text-destructive">{totalShort}</p></div>
          <div className="rounded-xl border bg-accent/30 p-3"><p className="text-xs text-muted-foreground">Suggested order</p><p className="text-xl font-bold">{totalSuggested}</p></div>
        </div>

        {needs.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Nothing was left unsupplied in the last {days} days.</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              <Button className="min-h-11 gap-1.5" disabled={aiBusy} onClick={askAi}><Sparkles className="h-4 w-4" /> {aiBusy ? 'Thinking…' : 'AI buying advice'}</Button>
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
                        {n.requests} request{n.requests === 1 ? '' : 's'} · {n.shops.join(', ') || 'Shop'} · last asked {formatISTDate(n.lastAskedAt)}
                      </p>
                    </div>
                    <Badge className={`shrink-0 capitalize ${TONE[n.priority]}`}>{n.priority}</Badge>
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-2 text-center text-xs">
                    <div className="rounded-lg bg-muted/50 p-2"><p className="text-muted-foreground">Asked</p><p className="text-base font-bold tabular-nums">{n.askedQty}</p></div>
                    <div className="rounded-lg bg-destructive/10 p-2"><p className="text-muted-foreground">Not supplied</p><p className="text-base font-bold tabular-nums text-destructive">{n.shortQty}</p></div>
                    <div className="rounded-lg bg-primary/10 p-2"><p className="text-muted-foreground">Order</p><p className="text-base font-bold tabular-nums text-primary">{n.suggestedQty}</p></div>
                  </div>
                  {n.reasons.length > 0 && <p className="mt-2 break-words text-xs text-muted-foreground">Warehouse note: {n.reasons.join(' · ')}</p>}
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">Suggested order = what was not supplied, plus one more week at the same pace. "Partly available" requests count as half until they are packed.</p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
