import { supabase } from '@/integrations/supabase/client';
import { z } from 'zod';
export const customerDraftSchema=z.object({shopId:z.string().uuid(),phone:z.string().regex(/^[1-9][0-9]{9,14}$/),body:z.string().trim().min(1).max(4096),customerName:z.string().trim().max(200).optional(),consent:z.boolean().optional()});
export async function saveCustomerDraft(input:z.input<typeof customerDraftSchema>) {
  const value=customerDraftSchema.parse(input);
  const {data:{user},error:authError}=await supabase.auth.getUser(); if(authError || !user)throw new Error('Sign in to save a customer message');
  const {data:adminId,error:tenantError}=await supabase.rpc('get_user_admin_id_secure',{user_uuid:user.id}); if(tenantError || !adminId)throw new Error('Your business account is not active');
  let {data:thread,error}=await supabase.from('customer_conversations').select('id').eq('admin_id',adminId).eq('shop_id',value.shopId).eq('phone',value.phone).is('deleted_at',null).maybeSingle();
  if(error)throw error;
  if(!thread){ const created=await supabase.from('customer_conversations').insert({admin_id:adminId,shop_id:value.shopId,phone:value.phone,customer_name:value.customerName || null,opted_in:value.consent || false}).select('id').single();if(created.error)throw created.error;thread=created.data; }
  if(!thread)throw new Error('Could not open customer conversation');
  if(value.consent){const consent=await supabase.from('customer_conversations').update({opted_in:true,opted_out_at:null}).eq('id',thread.id);if(consent.error)throw consent.error;}
  const {error:messageError}=await supabase.from('customer_messages').insert({conversation_id:thread.id,admin_id:adminId,shop_id:value.shopId,sender_id:user.id,direction:'outbound',body:value.body,delivery_status:'draft'});if(messageError)throw messageError;
  window.dispatchEvent(new Event('customer-drafts-updated'));
  return thread.id;
}
