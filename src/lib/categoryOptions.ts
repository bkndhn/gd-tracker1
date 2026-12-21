import { supabase } from '@/integrations/supabase/client';

/** Category names a business uses, from its category fields and the older category list. */
export async function fetchCategoryNames(adminId: string): Promise<string[]> {
  const [fields, legacy] = await Promise.all([
    supabase.from('custom_fields').select('id,name,standard_key').eq('admin_id', adminId).is('deleted_at', null),
    supabase.from('categories').select('name').eq('admin_id', adminId).is('deleted_at', null),
  ]);
  if (fields.error) throw fields.error;
  const ids = (fields.data || []).filter(f => f.standard_key === 'category' || /category/i.test(f.name)).map(f => f.id);
  const options = ids.length
    ? await supabase.from('custom_field_options').select('value').in('custom_field_id', ids).is('deleted_at', null)
    : { data: [], error: null };
  if (options.error) throw options.error;
  const seen = new Map<string, string>();
  [...(legacy.data || []).map(c => c.name), ...(options.data || []).map(o => o.value)].forEach(n => {
    const name = (n || '').trim();
    if (name && !seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), name);
  });
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}
