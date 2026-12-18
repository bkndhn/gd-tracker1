import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import type { AvailabilityStatus, ReceiptCondition, StockRequirement } from '@/hooks/useRequirements';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { formatISTDateTime } from '@/lib/dateUtils';
import { CheckCircle2, CircleSlash, CircleDashed, PackageCheck, AlertTriangle, History } from 'lucide-react';

export const AVAILABILITY: Record<AvailabilityStatus, { label: string; tone: string }> = {
  available: { label: 'Available', tone: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200' },
  partial: { label: 'Partly available', tone: 'border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200' },
  unavailable: { label: 'Not available', tone: 'border-destructive/40 bg-destructive/10 text-destructive' },
};
export const RECEIPT: Record<ReceiptCondition, string> = {
  good: 'All good', partial: 'Partly received', mismatch: 'Wrong item', damaged: 'Damaged in transit',
};
const AV_ICON = { available: CheckCircle2, partial: CircleDashed, unavailable: CircleSlash };

/** Shows the warehouse availability and the requester's after-receipt update on a request card. */
export function RequirementFeedbackInfo({ r }: { r: StockRequirement }) {
  if (!r.availability_status && !r.receipt_condition) return null;
  const Icon = r.availability_status ? AV_ICON[r.availability_status] : null;
  return (
    <div className="space-y-1.5 pt-1">
      {r.availability_status && Icon && (
        <div className={`rounded-lg border p-2 text-xs ${AVAILABILITY[r.availability_status].tone}`}>
          <p className="flex items-center gap-1.5 font-semibold"><Icon className="h-3.5 w-3.5 shrink-0" /> Warehouse: {AVAILABILITY[r.availability_status].label}</p>
          {r.availability_note && <p className="mt-0.5 break-words text-foreground">{r.availability_note}</p>}
          <p className="mt-0.5 text-[11px] text-muted-foreground">{r.availability_by_name || 'Warehouse'} · {formatISTDateTime(r.availability_at)}</p>
        </div>
      )}
      {r.receipt_condition && (
        <div className={`rounded-lg border p-2 text-xs ${r.receipt_condition === 'good' ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-amber-500/40 bg-amber-500/10'}`}>
          <p className="flex items-center gap-1.5 font-semibold">
            {r.receipt_condition === 'good' ? <PackageCheck className="h-3.5 w-3.5 shrink-0" /> : <AlertTriangle className="h-3.5 w-3.5 shrink-0" />}
            After receiving: {RECEIPT[r.receipt_condition]}
          </p>
          {r.receipt_note && <p className="mt-0.5 break-words text-foreground">{r.receipt_note}</p>}
          <p className="mt-0.5 text-[11px] text-muted-foreground">{r.receipt_note_by_name || 'Staff'} · {formatISTDateTime(r.receipt_note_at)}</p>
        </div>
      )}
    </div>
  );
}

export type FeedbackTarget = { req: StockRequirement; kind: 'availability' | 'receipt' };

interface DialogProps {
  target: FeedbackTarget | null;
  onClose: () => void;
  onSave: (req: StockRequirement, patch: any, trailNote: string) => Promise<boolean>;
}

export function RequirementFeedbackDialog({ target, onClose, onSave }: DialogProps) {
  const [choice, setChoice] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const isAvail = target?.kind === 'availability';

  useEffect(() => {
    if (!target) return;
    setChoice((isAvail ? target.req.availability_status : target.req.receipt_condition) || '');
    setNote((isAvail ? target.req.availability_note : target.req.receipt_note) || '');
  }, [target, isAvail]);

  const options: [string, string][] = isAvail
    ? Object.entries(AVAILABILITY).map(([k, v]) => [k, v.label])
    : Object.entries(RECEIPT);
  const noteRequired = !!choice && choice !== 'available' && choice !== 'good';
  const canSave = !!choice && (!noteRequired || note.trim().length > 0) && !busy;

  const save = async () => {
    if (!target || !canSave) return;
    setBusy(true);
    const clean = note.trim() || null;
    const label = isAvail ? AVAILABILITY[choice as AvailabilityStatus].label : RECEIPT[choice as ReceiptCondition];
    const patch = isAvail
      ? { availability_status: choice, availability_note: clean }
      : { receipt_condition: choice, receipt_note: clean };
    const ok = await onSave(target.req, patch, `${isAvail ? 'Availability' : 'After receiving'}: ${label}${clean ? ` — ${clean}` : ''}`);
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Dialog open={!!target} onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isAvail ? 'Is this stock available?' : 'Update after receiving'}</DialogTitle>
          <DialogDescription>
            {target && `${target.req.category || 'General'} · Size ${target.req.size} × ${target.req.quantity} · ${target.req.shop_name || 'Shop'}`}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="grid gap-2" role="radiogroup" aria-label={isAvail ? 'Availability' : 'Condition'}>
            {options.map(([value, label]) => (
              <button key={value} type="button" role="radio" aria-checked={choice === value} onClick={() => setChoice(value)}
                className={`min-h-12 rounded-xl border px-4 text-left text-sm font-medium transition ${choice === value ? 'border-primary bg-primary/10 text-primary ring-2 ring-primary/30' : 'hover:bg-muted'}`}>
                {label}
              </button>
            ))}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="feedback-note">Note {noteRequired ? '(required)' : '(optional)'}</Label>
            <Textarea id="feedback-note" rows={3} maxLength={500} value={note} onChange={e => setNote(e.target.value)}
              placeholder={isAvail ? 'e.g. Expected from supplier next week' : 'e.g. Received 4 of 5 pieces'} />
          </div>
          <p className="text-xs text-muted-foreground">Your name and the time are saved with this update.</p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" className="min-h-11" onClick={onClose}>Cancel</Button>
            <Button className="min-h-11" disabled={!canSave} onClick={save}>{busy ? 'Saving…' : 'Save update'}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

type TrailEvent = { id: string; from_status: string | null; to_status: string; actor_name: string | null; note: string | null; created_at: string };

/** Full who-did-what history of one stock request. */
export function RequirementTrailDialog({ req, onClose }: { req: StockRequirement | null; onClose: () => void }) {
  const [events, setEvents] = useState<TrailEvent[] | null>(null);
  useEffect(() => {
    if (!req) return;
    setEvents(null);
    (supabase.from('stock_requirement_events') as any)
      .select('id,from_status,to_status,actor_name,note,created_at').eq('requirement_id', req.id).order('created_at')
      .then(({ data }: { data: TrailEvent[] | null }) => setEvents(data ?? []));
  }, [req]);

  const steps = req ? [
    { id: 'asked', title: 'Requested', who: req.requested_by_name, at: req.created_at, note: req.note },
    ...(events ?? []).map(e => ({
      id: e.id,
      title: e.from_status === e.to_status ? 'Update' : e.to_status === 'requested' ? 'Reverted to requested' : `Marked ${e.to_status === 'moved' ? 'dispatched' : e.to_status}`,
      who: e.actor_name, at: e.created_at, note: e.note,
    })),
  ] : [];

  return (
    <Dialog open={!!req} onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-md max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><History className="h-5 w-5 text-primary" /> Request history</DialogTitle>
          <DialogDescription>
            {req && `${req.category || 'General'} · Size ${req.size} × ${req.quantity} · ${req.shop_name || 'Shop'}`}
          </DialogDescription>
        </DialogHeader>
        {events === null ? <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p> : (
          <ol className="relative ml-2 space-y-4 border-l pl-4">
            {steps.map(s => (
              <li key={s.id} className="relative">
                <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full bg-primary" />
                <p className="text-sm font-semibold capitalize">{s.title}</p>
                <p className="text-xs text-muted-foreground">{s.who || 'Staff'} · {formatISTDateTime(s.at)}</p>
                {s.note && <p className="mt-1 break-words rounded-md bg-muted/50 p-2 text-xs">{s.note}</p>}
              </li>
            ))}
          </ol>
        )}
      </DialogContent>
    </Dialog>
  );
}
