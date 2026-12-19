import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Lock, MessageSquareReply, Send } from 'lucide-react';
import { formatISTDateTime } from '@/lib/dateUtils';
import { toast } from 'sonner';

interface Reply {
  id: string; admin_id: string; entry_id: string; recipient_id: string; sender_id: string;
  sender_name: string | null; sender_role: string | null; message: string; created_at: string;
}
export interface ReplyTarget { entryId: string; adminId: string; recipientId: string; reporterName?: string | null; summary?: string | null }

const db = () => (supabase as any).from('visit_replies');

/** Private one-to-one thread between an admin and the person who logged a visit. */
export function VisitReplyThread({ target, onClose }: { target: ReplyTarget | null; onClose: () => void }) {
  const { profile } = useAuth();
  const [rows, setRows] = useState<Reply[] | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const entryId = target?.entryId;

  const load = useCallback(async () => {
    if (!entryId) return;
    const { data, error } = await db().select('*').eq('entry_id', entryId).order('created_at').limit(500);
    if (error) toast.error('Could not load replies');
    setRows(data ?? []);
  }, [entryId]);

  useEffect(() => { setRows(null); setText(''); load(); }, [load]);
  useEffect(() => {
    if (!entryId) return;
    const ch = supabase.channel(`visit-replies-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'visit_replies', filter: `entry_id=eq.${entryId}` }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [entryId, load]);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [rows]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const message = text.trim();
    if (!target || !profile?.id || !message || busy) return;
    setBusy(true);
    const { error } = await db().insert({
      admin_id: target.adminId, entry_id: target.entryId, recipient_id: target.recipientId, sender_id: profile.id, message: message.slice(0, 2000),
    });
    setBusy(false);
    if (error) return toast.error(error.message || 'Could not send the reply');
    setText(''); load();
  };

  const iAmReporter = profile?.id === target?.recipientId;
  return (
    <Dialog open={!!target} onOpenChange={o => !o && onClose()}>
      <DialogContent className="flex max-h-[88dvh] flex-col gap-3 sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><MessageSquareReply className="h-5 w-5 text-primary" /> {iAmReporter ? 'Reply from admin' : `Reply to ${target?.reporterName || 'staff'}`}</DialogTitle>
          <DialogDescription className="flex items-start gap-1.5 text-left">
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>Private — only the admin and {iAmReporter ? 'you' : (target?.reporterName || 'the person who logged this visit')} can see this.</span>
          </DialogDescription>
        </DialogHeader>
        {target?.summary && <p className="line-clamp-3 break-words rounded-lg border bg-muted/40 p-2 text-xs text-muted-foreground">Visit: {target.summary}</p>}
        <div className="min-h-[160px] flex-1 space-y-2 overflow-y-auto rounded-xl bg-muted/30 p-3">
          {rows === null ? <p className="py-8 text-center text-sm text-muted-foreground">Loading…</p>
            : rows.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">No replies yet.</p>
            : rows.map(m => {
              const mine = m.sender_id === profile?.id;
              return (
                <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[82%] rounded-2xl px-3 py-2 text-sm shadow-sm ${mine ? 'rounded-br-sm bg-primary text-primary-foreground' : 'rounded-bl-sm bg-card border'}`}>
                    {!mine && <p className="text-[11px] font-semibold text-primary">{m.sender_name || 'Staff'}</p>}
                    <p className="whitespace-pre-wrap break-words">{m.message}</p>
                    <p className={`mt-0.5 text-right text-[10px] ${mine ? 'text-primary-foreground/70' : 'text-muted-foreground'}`}>{formatISTDateTime(m.created_at)}</p>
                  </div>
                </div>
              );
            })}
          <div ref={endRef} />
        </div>
        <form onSubmit={send} className="flex items-center gap-2">
          <Input value={text} onChange={e => setText(e.target.value)} maxLength={2000} placeholder="Type a reply" className="h-12 rounded-full" aria-label="Reply" />
          <Button type="submit" size="icon" disabled={busy || !text.trim()} className="h-12 w-12 shrink-0 rounded-full" aria-label="Send reply"><Send className="h-5 w-5" /></Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

type EntryLike = { id: string; admin_id: string | null; employee_id: string | null; employee_name?: string | null; notes?: string | null };

/** Button on a visit: admins reply to the person who logged it; that person opens the admin's replies. */
export function VisitReplyButton({ entry }: { entry: EntryLike }) {
  const { profile, isAdmin } = useAuth();
  const [open, setOpen] = useState(false);
  if (!entry.employee_id || !entry.admin_id) return null;
  const mine = entry.employee_id === profile?.id;
  if (!isAdmin && !mine) return null;
  if (isAdmin && mine) return null;
  return (
    <>
      <Button variant="outline" size="sm" className="min-h-11 gap-1.5" onClick={() => setOpen(true)}>
        <MessageSquareReply className="h-4 w-4" /> {mine ? 'Admin replies' : `Reply to ${entry.employee_name || 'staff'}`}
      </Button>
      <VisitReplyThread
        target={open ? { entryId: entry.id, adminId: entry.admin_id, recipientId: entry.employee_id, reporterName: entry.employee_name, summary: entry.notes } : null}
        onClose={() => setOpen(false)} />
    </>
  );
}

/** List of private visit threads the signed-in person takes part in. */
export function VisitReplyInbox() {
  const { profile, isAdmin } = useAuth();
  const [rows, setRows] = useState<(Reply & { goods_damaged_entries?: { notes: string | null; employee_name: string | null; shops?: { name: string } | null } | null })[] | null>(null);
  const [target, setTarget] = useState<ReplyTarget | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await db()
      .select('*, goods_damaged_entries(notes, employee_name, shops(name))').order('created_at', { ascending: false }).limit(300);
    if (error) toast.error('Could not load visit replies');
    setRows(data ?? []);
  }, []);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!profile?.id) return;
    const ch = supabase.channel(`visit-reply-inbox-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'visit_replies', filter: isAdmin ? `admin_id=eq.${profile.id}` : `recipient_id=eq.${profile.id}` }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [profile?.id, isAdmin, load]);

  const threads = useMemo(() => {
    const seen = new Map<string, { last: Reply & { goods_damaged_entries?: any }; count: number }>();
    for (const r of rows ?? []) {
      const t = seen.get(r.entry_id);
      if (t) t.count += 1; else seen.set(r.entry_id, { last: r, count: 1 });
    }
    return [...seen.values()];
  }, [rows]);

  if (rows === null) return <p className="py-8 text-center text-sm text-muted-foreground">Loading…</p>;
  return (
    <div className="space-y-2">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Lock className="h-3.5 w-3.5" /> Private replies about a logged visit, seen only by the admin and the person who logged it.</p>
      {threads.length === 0 && (
        <p className="py-8 text-center text-sm text-muted-foreground">
          {isAdmin ? 'No replies yet. Open a visit in Reports and tap "Reply" to message the person who logged it.' : 'No replies from your admin yet.'}
        </p>
      )}
      {threads.map(({ last, count }) => {
        const e = last.goods_damaged_entries;
        return (
          <button key={last.entry_id} type="button"
            onClick={() => setTarget({ entryId: last.entry_id, adminId: last.admin_id, recipientId: last.recipient_id, reporterName: e?.employee_name, summary: e?.notes })}
            className="w-full min-h-14 rounded-xl border bg-card p-3 text-left transition hover:bg-muted/50">
            <div className="flex items-center justify-between gap-2">
              <p className="min-w-0 truncate text-sm font-semibold">{isAdmin ? (e?.employee_name || 'Staff') : 'Admin'}{e?.shops?.name ? ` · ${e.shops.name}` : ''}</p>
              <span className="shrink-0 text-[11px] text-muted-foreground">{formatISTDateTime(last.created_at)}</span>
            </div>
            <p className="truncate text-xs text-muted-foreground">{last.sender_id === profile?.id ? 'You: ' : ''}{last.message}</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">{count} message{count === 1 ? '' : 's'}</p>
          </button>
        );
      })}
      <VisitReplyThread target={target} onClose={() => { setTarget(null); load(); }} />
    </div>
  );
}
