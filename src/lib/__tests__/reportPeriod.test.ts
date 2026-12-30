import { describe, expect, it } from 'vitest';
import { reportPeriod, inReportPeriod } from '../reportPeriod';
describe('dated business reports',()=>{
 const now=Date.parse('2026-12-28T12:00:00Z');
 it('includes full first and last India days, not following days',()=>{
  const p=reportPeriod(30,'2026-12-01','2026-12-07',now);
  expect(p.days).toBe(7);
  expect(inReportPeriod('2026-11-30T18:30:00Z',p)).toBe(true);
  expect(inReportPeriod('2026-12-07T18:29:59Z',p)).toBe(true);
  expect(inReportPeriod('2026-12-07T18:30:00Z',p)).toBe(false);
 });
 it('keeps 7/30/90 day presets',()=>{expect(reportPeriod(90,undefined,undefined,now).start).toBe(now-90*86400000);});
 it('rejects reversed and future boundaries',()=>{
  expect(()=>reportPeriod(30,'2026-12-07','2026-12-01',now)).toThrow();
  expect(()=>reportPeriod(30,'2026-12-01','2026-12-29',now)).toThrow();
 });
});
