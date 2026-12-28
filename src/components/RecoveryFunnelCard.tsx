import { useMemo, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { HeartHandshake, Clock, AlertTriangle, IndianRupee } from 'lucide-react';
import { buildRecoveryFunnel, formatWait, type FunnelFollowUp } from '@/lib/recoveryFunnel';
import { formatINR, type InsightEntry } from '@/lib/lostSaleInsights';

const PERIODS = [7, 30, 90];
const STEP_TONE = ['bg-indigo-500', 'bg-sky-500', 'bg-amber-500', 'bg-emerald-500'];

/** Shows how many customers who left without buying were contacted, replied and bought. */
export function RecoveryFunnelCard({ entries, followUps }: { entries: InsightEntry[] | undefined; followUps: FunnelFollowUp[] }) {
  const [days, setDays] = useState(30);
  const funnel = useMemo(
    () => buildRecoveryFunnel((entries || []).map(e => ({ id: e.id, created_at: e.created_at, shop: e.shops?.name })), followUps, days),
    [entries, followUps, days],
  );
  const steps = [
    { label: 'Left without buying', value: funnel.lostVisits },
    { label: 'Contacted', value: funnel.contacted },
    { label: 'Replied', value: funnel.replied },
    { label: 'Came back and bought', value: funnel.wonBack },
  ];
  const top = Math.max(1, funnel.lostVisits);

  return (
    <Card className="overflow-hidden border-emerald-500/30">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2 text-lg"><HeartHandshake className="h-5 w-5 shrink-0 text-emerald-500" /> Win-back funnel</CardTitle>
            <CardDescription>From a customer leaving to coming back and buying.</CardDescription>
          </div>
          <div className="flex gap-1.5">
            {PERIODS.map(d => (
              <Button key={d} size="sm" variant={days === d ? 'default' : 'outline'} className="min-h-11 rounded-full px-4" onClick={() => setDays(d)}>{d} days</Button>
            ))}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {funnel.lostVisits === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No visits were logged in the last {days} days.</p>
        ) : (
          <>
            <div className="space-y-2.5">
              {steps.map((s, i) => (
                <div key={s.label}>
                  <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                    <span className="font-medium">{s.label}</span>
                    <span className="tabular-nums font-semibold">{s.value}{i > 0 && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{Math.round((s.value / top) * 100)}%</span>}</span>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-muted">
                    <div className={`h-full rounded-full ${STEP_TONE[i]} transition-all`} style={{ width: `${Math.max(s.value ? 3 : 0, (s.value / top) * 100)}%` }} />
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <div className="rounded-xl border bg-amber-500/10 p-3">
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><AlertTriangle className="h-3.5 w-3.5 text-amber-500" /> Not contacted after 2 days</p>
                <p className="text-2xl font-bold tabular-nums">{funnel.waiting}</p>
              </div>
              <div className="rounded-xl border bg-sky-500/10 p-3">
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Clock className="h-3.5 w-3.5 text-sky-500" /> Typical time to first message</p>
                <p className="text-2xl font-bold tabular-nums">{formatWait(funnel.medianHoursToContact)}</p>
              </div>
              <div className="rounded-xl border bg-emerald-500/10 p-3">
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><IndianRupee className="h-3.5 w-3.5 text-emerald-500" /> Sales won back</p>
                <p className="text-2xl font-bold tabular-nums">{formatINR(funnel.recovered)}</p>
                <p className="text-xs text-muted-foreground">{funnel.winRate}% of contacted customers bought</p>
              </div>
            </div>

            {funnel.shops.length > 1 && (
              <div className="overflow-x-auto rounded-xl border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/60 text-xs text-muted-foreground">
                    <tr><th className="px-3 py-2 text-left font-medium">Shop</th><th className="px-3 py-2 text-right font-medium">Left</th><th className="px-3 py-2 text-right font-medium">Contacted</th><th className="px-3 py-2 text-right font-medium">Bought</th></tr>
                  </thead>
                  <tbody>
                    {funnel.shops.slice(0, 6).map(s => (
                      <tr key={s.shop} className="border-t">
                        <td className="px-3 py-2 font-medium">{s.shop}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{s.lostVisits}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{s.contacted}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{s.wonBack}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
