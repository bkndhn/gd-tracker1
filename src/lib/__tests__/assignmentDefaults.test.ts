import { describe,it,expect } from 'vitest';
import { assignmentDefaults } from '../assignmentDefaults';
import { canRaiseForShop } from '../operationPermissions';
const fields=[{id:'category',name:'Category',standard_key:'category'},{id:'size',name:'Size',standard_key:'size'},{id:'customer',name:'Type of customer',standard_key:'customer_type'}];
const options={category:[{id:'opt-shirts',value:'Shirts',legacy_id:'shirts'}],size:[{id:'opt-m',value:'M',legacy_id:'medium'}],customer:[{id:'walk-in',value:'Walk in'}]};
describe('Assigned form defaults',()=>{
 it('selects the assigned category in visits',()=>expect(assignmentDefaults(fields,options,{categoryId:'shirts'})).toEqual({category:'opt-shirts'}));
 it('selects the assigned size in requirements',()=>expect(assignmentDefaults(fields,options,{sizeId:'medium'},true)).toEqual({size:'M'}));
 it('does not preselect customer type',()=>expect(assignmentDefaults(fields,options,{categoryId:'shirts',sizeId:'medium'})).not.toHaveProperty('customer'));
 it('does not choose a different category when the assignment is missing',()=>expect(assignmentDefaults(fields,options,{categoryId:'other-business'})).toEqual({}));
});
describe('Shop action permission',()=>{
 it('blocks staff raising requests for a different shop',()=>expect(canRaiseForShop('user','shop-a','shop-b')).toBe(false));
 it('allows staff to raise only their assigned shop',()=>expect(canRaiseForShop('user','shop-a','shop-a')).toBe(true));
 it('blocks managers without an assignment',()=>expect(canRaiseForShop('manager',null,'shop-a')).toBe(false));
 it('blocks warehouse staff raising shop requests',()=>expect(canRaiseForShop('warehouse','shop-a','shop-a')).toBe(false));
});
