import {describe,it,expect} from 'vitest';
import {buildDemandEvidence} from '../demandEvidence';
import {reportPeriod} from '../reportPeriod';
const p=reportPeriod(7,'2026-12-01','2026-12-07',Date.parse('2026-12-28'));
describe('purchase evidence',()=>{
 it('separates stockout visits from price objections and points out missing requests',()=>{
  const visit={category:'Shirt',size:'L',shop_id:'shop',shop_name:'Big shop',created_at:'2026-12-02T12:00:00Z'};
  const e=buildDemandEvidence([{...visit,reason:'No stock'},{...visit,reason:'Price too high'}],[],[],p)[0];
  expect(e.visits).toBe(2);expect(e.stockVisits).toBe(1);expect(e.requests).toBe(0);
 });
 it('does not count later visits or requests in an earlier custom range',()=>{
  expect(buildDemandEvidence([{category:'Shirt',size:'L',shop_id:'shop',created_at:'2026-12-08T12:00:00Z'}],[],[],p)).toEqual([]);
 });
});
