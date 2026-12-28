import { describe, it, expect } from 'vitest';
import { buildRecoveryFunnel, formatWait } from '../recoveryFunnel';
import { buildSupplierOrderMessage } from '../purchaseHelp';

const NOW = new Date('2026-12-28T12:00:00Z').getTime();
const visit = (id: string, daysAgo: number, shop = 'Big shop') => ({ id, shop, created_at: new Date(NOW - daysAgo * 86400000).toISOString() });
const fu = (entry_id: string, outcome: string, hoursAfterDaysAgo: [number, number], recovered_amount = 0) => ({
  entry_id, outcome, recovered_amount, sent_at: new Date(NOW - hoursAfterDaysAgo[0] * 86400000 + hoursAfterDaysAgo[1] * 3600000).toISOString(),
});

describe('Recovery funnel', () => {
  const visits = [visit('a', 10), visit('b', 9), visit('c', 5, 'Small shop'), visit('d', 1), visit('old', 60)];
  const followUps = [
    fu('a', 'no_reply', [10, 2]), fu('a', 'converted', [8, 0], 1500),
    fu('b', 'replied', [9, 6]),
    fu('old', 'converted', [59, 0], 9000),
  ];
  const f = buildRecoveryFunnel(visits, followUps, 30, NOW);

  it('counts each visit once at every step', () => {
    expect([f.lostVisits, f.contacted, f.replied, f.wonBack]).toEqual([4, 2, 2, 1]);
  });
  it('leaves out visits and money from before the period', () => expect(f.recovered).toBe(1500));
  it('works out the contact and win-back rates', () => {
    expect(f.contactRate).toBe(50);
    expect(f.winRate).toBe(50);
  });
  it('flags only uncontacted visits older than two days', () => expect(f.waiting).toBe(1));
  it('uses the first message for time to contact', () => expect(f.medianHoursToContact).toBe(4));
  it('puts the shop with the most uncontacted visits first', () => {
    const g = buildRecoveryFunnel([visit('a', 10), visit('b', 9), visit('c', 5, 'Small shop'), visit('e', 4, 'Small shop')], followUps, 30, NOW);
    expect(g.shops.map(s => s.shop)).toEqual(['Small shop', 'Big shop']);
  });
  it('shows no rates or time when there is nothing', () => {
    const empty = buildRecoveryFunnel([], [], 30, NOW);
    expect([empty.contactRate, empty.winRate, empty.medianHoursToContact]).toEqual([0, 0, null]);
    expect(formatWait(null)).toBe('—');
  });
});

describe('Supplier order message', () => {
  const need = (o: any) => ({ category: 'Shirt', size: 'L', suggestedQty: 6, urgent: false, priority: 'medium', ...o }) as any;
  it('lists only items with something to buy, with the total', () => {
    const msg = buildSupplierOrderMessage([need({}), need({ size: 'XL', suggestedQty: 0 }), need({ category: 'Pant', size: '32', suggestedQty: 4, urgent: true })], 'Kumar Stores');
    expect(msg).toContain('1. Shirt · L — 6 pcs');
    expect(msg).toContain('2. Pant · 32 — 4 pcs (urgent)');
    expect(msg).not.toContain('XL');
    expect(msg).toContain('Total: 10 pcs');
    expect(msg).toContain('Kumar Stores');
  });
  it('is empty when nothing needs buying', () => expect(buildSupplierOrderMessage([need({ suggestedQty: 0 })])).toBe(''));
});
