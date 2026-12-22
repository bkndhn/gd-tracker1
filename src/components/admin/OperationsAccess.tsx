import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useCachedData } from '@/hooks/useCachedData';
import { Button } from '@/components/ui/button';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { ShieldCheck, Check, X, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
const ACTIONS: Record<string,string> = { log_visit:'Log visit',raise_requirement:'Raise requirement',view_shop_visits:'Read shop visits (staff: own visits only)',view_requirements:'Read requirements',pack_dispatch_reject:'Pack / dispatch / reject',confirm_receipt:'Confirm receipt',customer_followups:'Customer follow-ups',manage_team:'Manage team and settings',undo_requirement:'Undo requirement status' };
export function OperationsAccess() {
  const { profile, adminId } = useAuth();
  const { shops, categories } = useCachedData();
  const [staff,setStaff]=useState<{id:string;name:string;role:string;shop_id:string|null;status:string}[]>([]);
  const [routes,setRoutes]=useState<{id:string;warehouse_id:string;category:string}[]>([]);
  const [categoryOptions,setCategoryOptions]=useState<string[]>([]);
  const [selected,setSelected]=useState(''); const [shop,setShop]=useState(''); const [category,setCategory]=useState('');
  const [warehouse,setWarehouse]=useState(''); const [result,setResult]=useState<Record<string,boolean|string>|null>(null); const [busy,setBusy]=useState(false);
  const canEdit=profile?.role==='admin';
  const load=useCallback(async () => {
    if (!adminId || !canEdit) return;
    const [p,w,f]=await Promise.all([supabase.from('profiles').select('id,name,role,shop_id,status').or(`id.eq.${adminId},admin_id.eq.${adminId}`).is('deleted_at',null).order('name'),supabase.from('warehouse_category_routes').select('id,warehouse_id,category').eq('admin_id',adminId).is('deleted_at',null),supabase.from('custom_fields').select('id,name,standard_key').eq('admin_id',adminId).is('deleted_at',null)]);
    if(p.error || w.error || f.error) { toast.error(p.error?.message || w.error?.message || f.error?.message); return; }
    setStaff(p.data || []); setRoutes(w.data || []);
    const ids=(f.data || []).filter(x => x.standard_key==='category' || /category/i.test(x.name)).map(x=>x.id);
    const {data,error}=ids.length ? await supabase.from('custom_field_options').select('value').in('custom_field_id',ids).is('deleted_at',null) : {data:[],error:null};
    if(error) toast.error(error.message);
    setCategoryOptions([...new Set([...categories.map(c=>c.name),...(data || []).map(o=>o.value)])].sort());
  },[adminId,canEdit,categories]);
  useEffect(()=>{load();},[load]);
  useEffect(()=>{window.addEventListener('warehouse-routes-changed',load);return()=>window.removeEventListener('warehouse-routes-changed',load);},[load]);
  useEffect(()=>{setResult(null);},[selected,shop,category]);
  if(!canEdit) return null;
  const check=async()=>{if(!selected || !shop) return toast.error('Select staff and a shop'); setBusy(true); const {data,error}=await supabase.rpc('inspect_staff_permissions',{_user_id:selected,_shop_id:shop,_category:category}); if(error) toast.error(error.message); else setResult(data as Record<string,boolean|string>); setBusy(false);};
  const add=async(list:string[])=>{if(!warehouse || !list.length) return toast.error('Select warehouse staff and a category'); setBusy(true); const {error}=await supabase.from('warehouse_category_routes').upsert(list.map(c=>({admin_id:adminId,warehouse_id:warehouse,category:c,deleted_at:null})),{onConflict:'admin_id,warehouse_id,category'}); if(error) toast.error(error.message); else {toast.success('Category routing saved'); await load(); setResult(null);} setBusy(false);};
  return <section className="space-y-5 border-t pt-6 min-w-0">
    <div><h3 className="font-semibold flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary"/>Role permissions & warehouse routing</h3></div>
    <div className="grid gap-3 sm:grid-cols-3">
      <div className="space-y-2 min-w-0"><Label>Staff member / role</Label><Select value={selected} onValueChange={id=>{setSelected(id);const s=staff.find(p=>p.id===id);if(s?.shop_id)setShop(s.shop_id);}}><SelectTrigger><SelectValue placeholder="Select staff"/></SelectTrigger><SelectContent>{staff.map(p=><SelectItem key={p.id} value={p.id}>{p.name} · {p.role}</SelectItem>)}</SelectContent></Select></div>
      <div className="space-y-2 min-w-0"><Label>Shop to check</Label><Select value={shop} onValueChange={setShop}><SelectTrigger><SelectValue placeholder="Select shop"/></SelectTrigger><SelectContent>{shops.map(s=><SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent></Select></div>
      <div className="space-y-2 min-w-0"><Label>Category to check / route</Label><Select value={category} onValueChange={setCategory}><SelectTrigger><SelectValue placeholder="Select category"/></SelectTrigger><SelectContent>{categoryOptions.map(c=><SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent></Select></div>
    </div>
    <Button onClick={check} disabled={busy || !selected || !shop} className="min-h-11"><ShieldCheck className="h-4 w-4 mr-2"/>Check assigned permissions</Button>
    {result && <div className="space-y-3"><div className="flex flex-wrap gap-2"><Badge variant="secondary">{String(result.role)}</Badge><Badge variant={result.active ? 'outline':'destructive'}>{result.active?'Active':'Blocked account'}</Badge><Badge variant="outline">Read-only check — no sign-in change</Badge></div><div className="grid sm:grid-cols-2 gap-x-6">{Object.entries(ACTIONS).map(([key,label])=><div key={key} className="flex gap-3 items-start py-3 border-b text-sm">{result[key] ? <Check className="h-5 w-5 shrink-0 text-primary"/>:<X className="h-5 w-5 shrink-0 text-muted-foreground"/>}<span className="flex-1 break-words">{label}</span><span className="text-muted-foreground shrink-0">{result[key]?'Allowed':'Blocked'}</span></div>)}</div></div>}
    <div className="border-t pt-4 space-y-3"><h4 className="font-medium">Route categories to warehouse staff</h4><div className="flex flex-col sm:flex-row gap-3"><Select value={warehouse} onValueChange={setWarehouse}><SelectTrigger className="sm:max-w-xs"><SelectValue placeholder="Select warehouse staff"/></SelectTrigger><SelectContent>{staff.filter(p=>p.role==='warehouse' && p.status==='active').map(p=><SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent></Select><Button className="min-h-11" onClick={()=>add([category])} disabled={busy || !warehouse || !category}><Plus className="h-4 w-4 mr-2"/>Assign selected category</Button><Button variant="outline" className="min-h-11" onClick={()=>add(categoryOptions)} disabled={busy || !warehouse || !categoryOptions.length}>Assign all categories</Button></div>
      {!staff.some(p=>p.role==='warehouse' && p.status==='active') && <p className="text-sm text-muted-foreground">No warehouse staff yet. Add a team member above with the role "Warehouse staff" and tick the categories they pack — they will appear here.</p>}
      {routes.map(r=><div key={r.id} className="flex items-center gap-3 border-b py-3"><div className="flex-1 min-w-0 text-sm break-words"><span className="font-medium">{r.category}</span><span className="text-muted-foreground"> → {staff.find(p=>p.id===r.warehouse_id)?.name || 'Warehouse staff'}</span></div><Button size="icon" variant="ghost" aria-label={`Remove ${r.category} assignment`} disabled={busy} onClick={async()=>{const {error}=await supabase.from('warehouse_category_routes').update({deleted_at:new Date().toISOString()}).eq('id',r.id);if(error)toast.error(error.message);else {load();setResult(null);}}}><Trash2 className="h-4 w-4"/></Button></div>)}
      {!routes.length && <p className="text-sm text-muted-foreground">No category routes. Only admins can fulfil until warehouse assignments are added.</p>}
    </div>
  </section>;
}
