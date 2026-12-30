import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useOptionShopLinks, OPTION_LINKS_CHANGED } from '@/hooks/useOptionShopLinks';
import { Card,CardHeader,CardTitle,CardDescription,CardContent } from '@/components/ui/card';
import { Select,SelectTrigger,SelectValue,SelectContent,SelectItem } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
export function OptionShopMapping(){
 const {adminId,isAdmin}=useAuth();const links=useOptionShopLinks(adminId);
 const [field,setField]=useState('');const [option,setOption]=useState('');const [shops,setShops]=useState<string[]>([]);const [busy,setBusy]=useState(false);
 const meta=useQuery({queryKey:['mapping-meta',adminId],enabled:!!adminId && isAdmin,queryFn:async()=>{
  const [f,o,s]=await Promise.all([
   supabase.from('custom_fields').select('id,name,scope,standard_key').eq('admin_id',adminId!).is('deleted_at',null),
   supabase.from('custom_field_options').select('id,value,custom_field_id').is('deleted_at',null),
   supabase.from('shops').select('id,name').eq('admin_id',adminId!).is('deleted_at',null)]);
  if(f.error||o.error||s.error)throw f.error||o.error||s.error;
  return {fields:(f.data||[]).filter(x=>x.standard_key!=='shop'&&x.name.toLowerCase()!=='shop'),options:o.data||[],shops:s.data||[]};
 }});
 if(!isAdmin)return null;
 const save=async()=>{
  if(!option||!adminId)return;setBusy(true);
  try{
   const old=(links.data||[]).filter(l=>l.custom_field_option_id===option);
   const add=shops.filter(id=>!old.some(l=>l.shop_id===id));
   if(add.length){const {error}=await supabase.from('option_shop_links').insert(add.map(id=>({admin_id:adminId,shop_id:id,custom_field_option_id:option})));if(error)throw error;}
   const remove=old.filter(l=>!shops.includes(l.shop_id)).map(l=>l.id);
   if(remove.length){const {error}=await supabase.from('option_shop_links').delete().in('id',remove);if(error)throw error;}
   window.dispatchEvent(new Event(OPTION_LINKS_CHANGED));await links.refetch();toast.success(shops.length?'Shop mapping saved':'Option is shared by all shops');
  }catch(e:any){toast.error(e.message||'Could not save mapping');}finally{setBusy(false);}
 };
 return <Card><CardHeader><CardTitle className="text-base">Relevant options by shop</CardTitle><CardDescription>Choose where each category, size or custom option is used. No shops selected means shared by all shops. Both Log Visit and Raise Stock use this mapping. Warehouse category routing remains under Team &amp; User Management.</CardDescription></CardHeader><CardContent className="space-y-4">
 {(meta.isLoading||links.isLoading)&&<p role="status">Loading shop mapping…</p>}
 {(meta.isError||links.isError)&&<p role="alert" className="text-destructive">Could not load mapping. Reload before making changes.</p>}
 <div className="grid gap-3 sm:grid-cols-2">
 <Select value={field} onValueChange={v=>{setField(v);setOption('');setShops([]);}}><SelectTrigger aria-label="Field to map"><SelectValue placeholder="Select field"/></SelectTrigger><SelectContent>{meta.data?.fields.map(f=><SelectItem key={f.id} value={f.id}>{f.name} · {f.scope}</SelectItem>)}</SelectContent></Select>
 <Select value={option} onValueChange={v=>{setOption(v);setShops((links.data||[]).filter(l=>l.custom_field_option_id===v).map(l=>l.shop_id));}}><SelectTrigger aria-label="Option to map"><SelectValue placeholder="Select option"/></SelectTrigger><SelectContent>{meta.data?.options.filter(o=>o.custom_field_id===field).map(o=><SelectItem key={o.id} value={o.id}>{o.value}</SelectItem>)}</SelectContent></Select>
 </div>
 {option && <><div className="grid gap-2 sm:grid-cols-2">{meta.data?.shops.map(s=><label key={s.id} className="flex min-h-11 items-center gap-3 rounded-xl border px-3"><Checkbox checked={shops.includes(s.id)} onCheckedChange={v=>setShops(v?[...shops,s.id]:shops.filter(id=>id!==s.id))}/>{s.name}</label>)}</div><p className="text-xs text-muted-foreground">{shops.length?`${shops.length} shops selected. Other shops will not be offered this option.`:'Shared option — available at every permitted shop.'} Changing mapping does not rewrite historical visits or requests.</p><Button disabled={busy||links.isError||meta.isError} onClick={save} className="min-h-11">{busy?'Saving…':'Save shop mapping'}</Button></>}
 </CardContent></Card>;
}
