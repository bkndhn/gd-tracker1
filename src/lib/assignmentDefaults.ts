export interface AssignmentField { id: string; name: string; standard_key?: string | null; is_standard?: boolean; }
export interface AssignmentOption { id: string; value: string; legacy_id?: string | null; }
export function assignmentDefaults(fields: AssignmentField[], options: Record<string, AssignmentOption[]>, assignment: { categoryId?: string | null; sizeId?: string | null; categoryName?: string; sizeName?: string; shopId?: string | null }, asLabel = false): Record<string, string> {
  const result: Record<string,string> = {};
  for (const field of fields) {
    const key = field.standard_key || field.name.trim().toLowerCase();
    const id = key === 'category' ? assignment.categoryId : key === 'size' ? assignment.sizeId : key === 'shop' ? assignment.shopId : null;
    const name = key === 'category' ? assignment.categoryName : key === 'size' ? assignment.sizeName : undefined;
    if (!id && !name) continue;
    const option = (options[field.id] || []).find(o => (id && o.legacy_id === id) || (name && o.value.trim().toLowerCase() === name.trim().toLowerCase()));
    if (option) result[field.id] = asLabel ? option.value : option.id;
  }
  return result;
}
