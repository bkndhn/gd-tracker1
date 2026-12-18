import { describe, it, expect } from 'vitest';
import { buildPurchaseNeeds, shortQuantity } from '../purchaseHelp';
import { canAddReceiptUpdate, canSetAvailability } from '../operationPermissions';

const NOW = new Date('2026-12-18T12:00:00Z').getTime();
const req = (o: any) => ({
  id: Math.random().toString(), admin_id: 'a', shop_id: 's1', shop_name: 'Anna Nagar', requested_by: 'u1',
  category: 'Shirts', size: '40', quantity: 5, urgency: 'normal', status: 'requested', packed_qty: null,
  availability_status: null, created_at: '2026-12-15T10:00:00Z', ...o,
}) as any;

describe('Not-supplied quantity', () => {
  it('counts the whole request when it was rejected', () => expect(shortQuantity(req({ status: 'rejected' }))).toBe(5));
  it('counts the whole request when the warehouse says not available', () => expect(shortQuantity(req({ availability_status: 'unavailable' }))).toBe(5));
  it('counts only the missing pieces when packed short', () => expect(shortQuantity(req({ status: 'received', packed_qty: 3 }))).toBe(2));
  it('counts nothing when fully supplied', () => expect(shortQuantity(req({ status: 'received', packed_qty: 5 }))).toBe(0));
  it('counts nothing for an open request marked available', () => expect(shortQuantity(req({ availability_status: 'available' }))).toBe(0));
});

describe('Purchase help list', () => {
  it('merges the same category and size and suggests missing plus one week', () => {
    const needs = buildPurchaseNeeds([
      req({ status: 'rejected', quantity: 4 }),
      req({ availability_status: 'unavailable', quantity: 3, category: 'shirts ', shop_name: 'T Nagar' }),
      req({ status: 'received', packed_qty: 5 }),
    ], 7, NOW);
    expect(needs).toHaveLength(1);
    expect(needs[0]).toMatchObject({ requests: 2, shortQty: 7, suggestedQty: 14, priority: 'high', shops: ['Anna Nagar', 'T Nagar'] });
  });
  it('ignores requests older than the chosen period', () =>
    expect(buildPurchaseNeeds([req({ status: 'rejected', created_at: '2026-10-01T00:00:00Z' })], 30, NOW)).toEqual([]));
});

describe('Who can update a stock request', () => {
  const received = { status: 'received', requested_by: 'u1', shop_id: 's1' };
  it('lets the requester add an update after receiving', () => expect(canAddReceiptUpdate(received, { id: 'u1', role: 'user', shopId: 's1' })).toBe(true));
  it('blocks another staff member of the same shop', () => expect(canAddReceiptUpdate(received, { id: 'u2', role: 'user', shopId: 's1' })).toBe(false));
  it('blocks a manager of a different shop', () => expect(canAddReceiptUpdate(received, { id: 'm1', role: 'manager', shopId: 's2' })).toBe(false));
  it('blocks the update before stock is received', () => expect(canAddReceiptUpdate({ ...received, status: 'moved' }, { id: 'u1', role: 'user', shopId: 's1' })).toBe(false));
  it('blocks warehouse staff from the receipt update', () => expect(canAddReceiptUpdate(received, { id: 'w1', role: 'warehouse' })).toBe(false));
  it('lets only fulfilling staff set availability on open requests', () => {
    expect(canSetAvailability({ status: 'requested' }, true)).toBe(true);
    expect(canSetAvailability({ status: 'requested' }, false)).toBe(false);
    expect(canSetAvailability({ status: 'received' }, true)).toBe(false);
  });
});
