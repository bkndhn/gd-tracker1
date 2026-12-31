import { describe,it,expect } from 'vitest';
import { optionAvailable,optionsForShop } from '../optionShopMapping';
describe('relevant shop options',()=>{
 const links=[{custom_field_option_id:'shirt',shop_id:'big'}];
 it('only mapped shops see a restricted option',()=>{expect(optionAvailable('shirt','big',links)).toBe(true);expect(optionAvailable('shirt','small',links)).toBe(false);expect(optionAvailable('shirt',null,links)).toBe(false);});
 it('unmapped options remain shared',()=>{expect(optionAvailable('pant','small',links)).toBe(true);});
 it('filters options without changing existing records',()=>{const opts={category:[{id:'shirt'},{id:'pant'}]};expect(optionsForShop(opts,'small',links).category).toEqual([{id:'pant'}]);expect(opts.category).toHaveLength(2);});
});
