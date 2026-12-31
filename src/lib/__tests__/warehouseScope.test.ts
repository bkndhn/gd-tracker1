import {describe,it,expect} from 'vitest';
import { matchingWarehouses } from '../warehouseScope';
describe('warehouse routing',()=>{
 const routes=[{id:'shirt-upstairs',shops:['big'],categories:['Shirt']},{id:'shirt-depot',shops:['small'],categories:['Shirt']},{id:'pants-ground',shops:['big'],categories:['Pant']}];
 it('routes by both shop and category, not by shared building',()=>{expect(matchingWarehouses(routes,'big','Shirt')).toEqual(['shirt-upstairs']);});
 it('permits several matching destinations only as an explicit choice',()=>{expect(matchingWarehouses([...routes,{id:'overflow',shops:['big'],categories:['Shirt']}],'big','shirt')).toEqual(['shirt-upstairs','overflow']);});
 it('does not route other locations or categories',()=>{expect(matchingWarehouses(routes,'other','Shirt')).toEqual([]);});
});
