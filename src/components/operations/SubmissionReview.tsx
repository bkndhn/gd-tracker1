import { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Check, Pencil, Paperclip } from 'lucide-react';
export function SubmissionReview({ open, onOpenChange, title, rows, notes, images = [], voice, busy, onConfirm }: { open: boolean; onOpenChange: (v: boolean) => void; title: string; rows: { label: string; value: string }[]; notes?: string; images?: File[]; voice?: File | null; busy: boolean; onConfirm: () => void }) {
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => { const next = images.map(f => URL.createObjectURL(f)); setUrls(next); return () => next.forEach(u => URL.revokeObjectURL(u)); }, [images]);
  return <Dialog open={open} onOpenChange={v => { if (!busy) onOpenChange(v); }}><DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg"><DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>Confirm this record before saving.</DialogDescription></DialogHeader>
    <dl className="divide-y divide-border">{rows.map((r,i) => <div key={i} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-3 py-2.5 text-sm"><dt className="text-muted-foreground break-words">{r.label}</dt><dd className="font-medium whitespace-pre-wrap break-words">{r.value || 'Not entered'}</dd></div>)}</dl>
    {notes && <div className="text-sm whitespace-pre-wrap break-words border-t pt-3">{notes}</div>}
    {!!images.length && <div className="grid grid-cols-3 gap-2">{urls.map((url,i) => <figure key={url} className="min-w-0"><img src={url} alt={`Attachment ${i+1}`} className="aspect-square w-full rounded-md object-contain bg-muted"/><figcaption className="text-xs break-words mt-1">{images[i]?.name}</figcaption></figure>)}</div>}
    {voice && <div className="space-y-2"><p className="text-sm flex gap-2"><Paperclip className="h-4 w-4 shrink-0"/>Voice note attached</p><VoicePreview file={voice}/></div>}
    <div className="flex flex-col-reverse sm:flex-row gap-2"><Button variant="outline" className="min-h-11 flex-1" disabled={busy} onClick={() => onOpenChange(false)}><Pencil className="h-4 w-4 mr-2"/>Edit details</Button><Button className="min-h-11 flex-1" disabled={busy} onClick={onConfirm}><Check className="h-4 w-4 mr-2"/>{busy ? 'Saving…' : 'Confirm & save'}</Button></div>
  </DialogContent></Dialog>;
}
function VoicePreview({ file }: { file: File }) { const [url,setUrl]=useState(''); useEffect(() => { const u=URL.createObjectURL(file); setUrl(u); return () => URL.revokeObjectURL(u); },[file]); return <audio controls src={url} className="w-full"/>; }
