import { describe, it, expect } from 'vitest';
import { isLowStock, stockItemCode } from '@/components/StockInventory';
describe('stock inventory', () => {
  it('flags low stock at or below the low-stock level', () => {
    expect(isLowStock({ quantity: 3, min_qty: 3 })).toBe(true);
    expect(isLowStock({ quantity: 4, min_qty: 3 })).toBe(false);
    expect(isLowStock({ quantity: 0, min_qty: 0 })).toBe(true);
  });
  it('builds item sticker codes', () => { expect(stockItemCode({ id: 'abc' })).toBe('STK-abc'); });
});

import { demandKey, sortStock, stockShortfall } from '@/components/StockInventory';

describe('warehouse stock against shop requests', () => {
  it('matches a request to a shelf item ignoring case and spaces', () => expect(demandKey(' Shirts', '40 ')).toBe(demandKey('shirts', '40')));
  it('is short by what shops wait for beyond the shelf', () => expect(stockShortfall({ quantity: 3 }, 5)).toBe(2));
  it('is not short when the shelf covers the requests', () => expect(stockShortfall({ quantity: 8 }, 5)).toBe(0));
  it('puts the item furthest below its low level first', () => {
    const rows = [
      { item: 'A', size: '', quantity: 10, min_qty: 2, updated_at: '2026-12-01' },
      { item: 'B', size: '', quantity: 1, min_qty: 5, updated_at: '2026-12-02' },
    ];
    expect(sortStock(rows, 'lowest')[0].item).toBe('B');
  });
});
