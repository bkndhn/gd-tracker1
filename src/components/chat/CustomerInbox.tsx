import { useCallback,useEffect,useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useCachedData } from '@/hooks/useCachedData';
import { saveCustomerDraft } from '@/lib/customerDrafts';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Select,SelectTrigger,SelectContent,SelectValue,SelectItem } from '@/components/ui/select';
import { ArrowLeft,Save,Plus,RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { ArrivalMatches } from './ArrivalMatches';
import { ARRIVALS_CHANGED } from '@/hooks/useArrivalCount';
type Conversation={id:string;phone:string;customer_name:string|null;shop_id:string;opted_in:boolean;opted_out_at:string|null};
type Message={id:string;body:string;direction:string;delivery_status:string;created_at:string;sender_id:string|null};
export function CustomerInbox() {
 const {profile,adminId}=useAuth();const {shops}=useCachedData();
 const [threads,setThreads]=useState<Conversation[]>([]);const [active,setActive]=useState<Conversation|null>(null);const [messages,setMessages]=useState<Message[]>([]);
 const [creating,setCreating]=useState(false);const [phone,setPhone]=useState('');const [name,setName]=useState('');const [shop,setShop]=useState('');const [text,setText]=useState('');const [consent,setConsent]=useState(false);const [busy,setBusy]=useState(false);const [error,setError]=useState('');
 const [candidate,setCandidate]=useState<string|null>(null);
 const allowedShops=profile?.role==='admin' ? shops : shops.filter(s=>s.id===profile?.shop_id);
 const load=useCallback(async()=>{if(!adminId)return;const t=await supabase.from('customer_conversations').select('id,phone,customer_name,shop_id,opted_in,opted_out_at').eq('admin_id',adminId).is('deleted_at',null).order('updated_at',{ascending:false}).limit(200);setError(t.error?.message || '');setThreads(t.data || []);},[adminId]);
 const loadMessages=useCallback(async()=>{if(!active){setMessages([]);return;}const {data,error}=await supabase.from('customer_messages').select('id,body,direction,delivery_status,created_at,sender_id').eq('conversation_id',active.id).order('created_at',{ascending:false}).limit(200);if(error)setError(error.message);else setMessages((data || []).reverse());},[active]);
 useEffect(()=>{load();},[load]);useEffect(()=>{loadMessages();},[loadMessages]);
 useEffect(()=>{if(!adminId)return;const c=supabase.channel(`customer-inbox-${adminId}-${crypto.randomUUID()}`).on('postgres_changes',{event:'*',schema:'public',table:'customer_messages',filter:`admin_id=eq.${adminId}`},()=>{load();loadMessages();}).on('postgres_changes',{event:'*',schema:'public',table:'customer_conversations',filter:`admin_id=eq.${adminId}`},load).subscribe();window.addEventListener('customer-drafts-updated',load);return()=>{supabase.removeChannel(c);window.removeEventListener('customer-drafts-updated',load);};},[adminId,load,loadMessages]);
 const save=async()=>{if(busy)return;setBusy(true);try{await saveCustomerDraft({shopId:active?.shop_id || profile?.shop_id || shop,phone:active?.phone || phone,customerName:active?.customer_name || name,body:text,consent});if(candidate){const done=await supabase.from('product_arrival_candidates').update({status:'dismissed'}).eq('id',candidate);if(done.error)toast.error(done.error.message);setCandidate(null);window.dispatchEvent(new Event(ARRIVALS_CHANGED));}setText('');setConsent(false);setCreating(false);await load();await loadMessages();toast.success('Draft saved to the business inbox — not sent');}catch(e){toast.error(e instanceof Error?e.message:'Could not save draft');}finally{setBusy(false);}};
 if(profile?.role==='warehouse' || profile?.role==='super_admin')return null;
 return <section className="space-y-4 min-w-0">
  <div className="flex flex-wrap gap-2 items-center"><h3 className="font-semibold flex-1">Customer WhatsApp inbox</h3><Button size="icon" variant="ghost" aria-label="Refresh customer inbox" onClick={()=>{load();loadMessages();}}><RefreshCw className="h-4 w-4"/></Button><Button size="sm" variant="outline" onClick={()=>{setCandidate(null);setPhone('');setActive(null);setCreating(true);setText('');}}><Plus className="h-4 w-4 mr-2"/>New customer</Button></div>
  <Badge variant="secondary" className="whitespace-normal">Official WhatsApp not connected · drafts only</Badge>
  {error && <p role="alert" className="text-sm text-destructive break-words">{error}</p>}
  {!active && !creating && <ArrivalMatches onReview={r=>{setCandidate(r.candidateId);setPhone(r.phone);setShop(r.shopId);setName('');setActive(null);setCreating(true);setText(r.text);}}/>}
  {!active && !creating && <div className="divide-y divide-border">{threads.map(t=><Button key={t.id} variant="ghost" className="w-full h-auto min-h-14 justify-start py-3 text-left" onClick={()=>{setActive(t);setText('');}}><div className="min-w-0 space-y-1"><p className="font-medium break-words">{t.customer_name || `+${t.phone}`}</p><p className="text-xs text-muted-foreground break-words">{shops.find(s=>s.id===t.shop_id)?.name} · {t.opted_out_at?'Opted out':t.opted_in?'Consent recorded':'Consent needed'}</p></div></Button>)}{!threads.length && <p className="text-sm text-muted-foreground py-8 text-center">No customer conversations yet.</p>}</div>}
  {(active || creating) && <div className="space-y-3"><Button variant="ghost" onClick={()=>{setCandidate(null);setActive(null);setCreating(false);setText('');}}><ArrowLeft className="h-4 w-4 mr-2"/>All customers</Button>
   {candidate && <p className="text-sm text-muted-foreground">Stock has arrived for this customer. Check the number and message, then save the draft.</p>}
   {creating ? <div className="grid sm:grid-cols-2 gap-3"><div className="space-y-1"><Label>Customer name</Label><Input value={name} maxLength={200} onChange={e=>setName(e.target.value)}/></div><div className="space-y-1"><Label>Phone with country code</Label><Input inputMode="tel" placeholder="919876543210" maxLength={15} value={phone} onChange={e=>setPhone(e.target.value.replace(/\D/g,''))}/></div>{!profile?.shop_id && <div className="space-y-1"><Label>Shop</Label><Select value={shop} onValueChange={setShop}><SelectTrigger><SelectValue placeholder="Select shop"/></SelectTrigger><SelectContent>{allowedShops.map(s=><SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent></Select></div>}</div>:<h4 className="font-medium break-words">{active?.customer_name || `+${active?.phone}`}</h4>}
   {active && <div className="space-y-3 max-h-72 overflow-y-auto">{messages.map(m=><div key={m.id} className={`max-w-[90%] rounded-lg p-3 text-sm ${m.direction==='outbound'?'ml-auto bg-primary/10':'mr-auto bg-muted'}`}><p className="whitespace-pre-wrap break-words">{m.body}</p><p className="text-xs text-muted-foreground mt-2">{m.delivery_status} · {new Date(m.created_at).toLocaleString()}</p></div>)}{!messages.length && <p className="text-sm text-muted-foreground">No messages yet.</p>}</div>}
   <Label htmlFor="customer-draft">Message draft</Label><Textarea id="customer-draft" value={text} maxLength={4096} rows={4} onChange={e=>setText(e.target.value)}/><label className="flex items-center gap-3 min-h-11 text-sm"><Checkbox checked={consent} onCheckedChange={v=>setConsent(v===true)}/>Customer agreed to receive product updates</label>
   <Button onClick={save} disabled={busy || !text.trim()} className="w-full min-h-11"><Save className="h-4 w-4 mr-2"/>{busy?'Saving…':'Save business draft'}</Button>
  </div>}
 </section>;
}
