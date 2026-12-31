import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { useWarehouses, WAREHOUSES_CHANGED } from '@/hooks/useWarehouses';
import { supabase } from '@/integrations/supabase/client';
import { fetchCategoryNames } from '@/lib/categoryOptions';
import { Card,CardHeader,CardTitle,CardDescription,CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog,DialogContent,DialogTitle,DialogDescription } from '@/components/ui/dialog';
import { toast } from 'sonner';
const blank=()=>({id:'',name:'',location:'',floor:'',note:'',members:[] as string[],shops:[] as string[],categories:[] as string[]});
export function WarehouseManagement(){
 const {adminId,isAdmin}=useAuth();const warehouse=useWarehouses();const [open,setOpen]=useState(false);const [draft,setDraft]=useState(blank);const [busy,setBusy]=useState(false);
 const meta=useQuery({queryKey:['warehouse-setup-meta',adminId],enabled:!!adminId&&isAdmin,queryFn:async()=>{
  const [p,s,c]=await Promise.all([supabase.from('profiles').select('id,name,role').eq('admin_id',adminId!).is('deleted_at',null).in('role',['warehouse','manager']),supabase.from('shops').select('id,name').eq('admin_id',adminId!).is('deleted_at',null),fetchCategoryNames(adminId!)]);
  if(p.error||s.error)throw p.error||s.error;return {staff:p.data||[],shops:s.data||[],categories:c};
 }});
 if(!isAdmin)return null;
 const edit=(w:any)=>{setDraft({...blank(),id:w.id,name:w.name,location:w.location,floor:w.floor,note:w.note,members:(warehouse.data?.members||[]).filter(m=>m.warehouse_id===w.id).map(m=>m.profile_id),shops:(warehouse.data?.shops||[]).filter(m=>m.warehouse_id===w.id).map(m=>m.shop_id),categories:(warehouse.data?.categories||[]).filter(m=>m.warehouse_id===w.id).map(m=>m.category)});setOpen(true);};
 const save=async()=>{
  if(!draft.name.trim()||!adminId)return toast.error('Enter a warehouse name');
  if(!draft.shops.length||!draft.categories.length)return toast.error('Choose at least one shop and category');
  setBusy(true);
  try{
   const record={admin_id:adminId,name:draft.name.trim(),location:draft.location.trim(),floor:draft.floor.trim(),note:draft.note.trim()};let id=draft.id;
   if(id){const {error}=await supabase.from('warehouses').update(record).eq('id',id);if(error)throw error;}
   else{const {data,error}=await supabase.from('warehouses').insert(record).select('id').single();if(error)throw error;id=data.id;setDraft(d=>({...d,id}));}
   for(const [table,key,values] of [['warehouse_members','profile_id',draft.members],['warehouse_shops','shop_id',draft.shops],['warehouse_categories','category',draft.categories]] as const){
    const db=supabase as any;const {data:existing,error:readError}=await db.from(table).select(`id,${key}`).eq('warehouse_id',id).is('deleted_at',null);if(readError)throw readError;
    if(values.length){const {error}=await db.from(table).upsert(values.map(v=>({admin_id:adminId,warehouse_id:id,[key]:v,deleted_at:null})),{onConflict:`warehouse_id,${key}`});if(error)throw error;}
    const remove=(existing||[]).filter((x:any)=>!values.includes(x[key])).map((x:any)=>x.id);
    if(remove.length){const {error}=await db.from(table).update({deleted_at:new Date().toISOString()}).in('id',remove);if(error)throw error;}
   }
   window.dispatchEvent(new Event(WAREHOUSES_CHANGED));await warehouse.refetch();setOpen(false);toast.success('Warehouse and assignments saved');
  }catch(e:any){toast.error(e.message||'Some assignments could not be saved. Review this warehouse before using it.');await warehouse.refetch();}finally{setBusy(false);}
 };
 const choose=(key:'members'|'shops'|'categories',value:string,v:boolean)=>setDraft(d=>({...d,[key]:v?[...d[key],value]:d[key].filter(x=>x!==value)}));
 return <Card><CardHeader><CardTitle className="text-base">Warehouses, floors &amp; locations</CardTitle><CardDescription>One building with several floors, separate buildings, or a warehouse that moves later. Each has its own stock, handlers, categories and shops. A manager can handle a warehouse only when assigned here.</CardDescription></CardHeader><CardContent className="space-y-3">
 <Button className="min-h-11" onClick={()=>{setDraft(blank());setOpen(true);}}>Add warehouse</Button>
 {warehouse.isLoading&&<p role="status">Loading warehouses…</p>}{warehouse.isError&&<p role="alert">Could not load warehouses.</p>}
 {!warehouse.isLoading&&!warehouse.data?.warehouses.length&&<p className="text-sm text-muted-foreground">No warehouses configured. Create a floor or location, then assign its people, categories and shops. Existing unassigned stock stays with the admin until allocated.</p>}
 {warehouse.data?.warehouses.map(w=><div key={w.id} className="rounded-xl border p-3 flex flex-wrap gap-3 items-center"><div className="flex-1 min-w-0"><p className="font-semibold break-words">{w.name}</p><p className="text-xs text-muted-foreground">{[w.location,w.floor].filter(Boolean).join(' · ')||'Location not set'}</p><p className="text-xs">{warehouse.data!.members.filter(m=>m.warehouse_id===w.id).length} handlers · {warehouse.data!.shops.filter(m=>m.warehouse_id===w.id).length} shops · {warehouse.data!.categories.filter(m=>m.warehouse_id===w.id).map(m=>m.category).join(', ')}</p></div><Button variant="outline" className="min-h-11" onClick={()=>edit(w)}>Edit assignments</Button></div>)}
 <Dialog open={open} onOpenChange={v=>{if(!busy)setOpen(v);}}><DialogContent className="max-h-[90dvh] overflow-y-auto"><DialogTitle>{draft.id?'Edit warehouse':'Add warehouse'}</DialogTitle><DialogDescription>Moving a location or changing a floor does not merge stock or rewrite completed requests.</DialogDescription>
 <Label htmlFor="warehouse-name">Warehouse name</Label><Input id="warehouse-name" maxLength={120} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/>
 <div className="grid grid-cols-2 gap-3"><div><Label htmlFor="warehouse-location">Location / building</Label><Input id="warehouse-location" maxLength={200} value={draft.location} onChange={e=>setDraft({...draft,location:e.target.value})}/></div><div><Label htmlFor="warehouse-floor">Floor / unit</Label><Input id="warehouse-floor" maxLength={80} value={draft.floor} onChange={e=>setDraft({...draft,floor:e.target.value})}/></div></div>
 <Label htmlFor="warehouse-note">Handling notes</Label><Input id="warehouse-note" maxLength={500} value={draft.note} onChange={e=>setDraft({...draft,note:e.target.value})}/>
 {meta.isError&&<p role="alert">Could not load assignment choices.</p>}
 <p className="font-medium">Assigned handlers / warehouse managers</p>{!meta.data?.staff.length&&<p className="text-xs text-muted-foreground">Add warehouse staff in Team &amp; User Management first.</p>}{meta.data?.staff.map(p=><label key={p.id} className="flex items-center gap-3 min-h-11"><Checkbox checked={draft.members.includes(p.id)} onCheckedChange={v=>choose('members',p.id,v===true)}/>{p.name} · {p.role}</label>)}
 <p className="font-medium">Permitted shops</p>{meta.data?.shops.map(s=><label key={s.id} className="flex items-center gap-3 min-h-11"><Checkbox checked={draft.shops.includes(s.id)} onCheckedChange={v=>choose('shops',s.id,v===true)}/>{s.name}</label>)}
 <p className="font-medium">Handled categories</p>{meta.data?.categories.map(c=><label key={c} className="flex items-center gap-3 min-h-11"><Checkbox checked={draft.categories.includes(c)} onCheckedChange={v=>choose('categories',c,v===true)}/>{c}</label>)}
 <div className="flex gap-3"><Button variant="outline" className="min-h-11 flex-1" disabled={busy} onClick={()=>setOpen(false)}>Cancel</Button><Button className="min-h-11 flex-1" disabled={busy||meta.isLoading||meta.isError} onClick={save}>{busy?'Saving…':'Save warehouse'}</Button></div>
 </DialogContent></Dialog></CardContent></Card>;
}
