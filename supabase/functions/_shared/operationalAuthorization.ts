export interface StaffAssignment { id: string; admin_id: string | null; role: string; status: string; deleted_at: string | null; shop_id: string | null; }
export function permitsIntakeShop(staff: StaffAssignment | null, adminId: string, shopId: string): boolean {
 if (!staff || staff.deleted_at || staff.status !== 'active') return false;
 if (staff.role==='admin') return staff.id===adminId;
 return ['user','manager'].includes(staff.role) && staff.admin_id===adminId && !!staff.shop_id && staff.shop_id===shopId;
}
export function normalizeInternationalPhone(value: string): string | null {
 const digits=value.replace(/\D/g,'');
 if(digits.length===10 && /^[6-9]/.test(digits))return `91${digits}`;
 return /^[1-9][0-9]{10,14}$/.test(digits)?digits:null;
}
