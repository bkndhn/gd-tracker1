import { describe, it, expect } from 'vitest';
import { arrivalDraft, toWhatsAppPhone } from '../arrivalMessage';

describe('Arrival follow-up draft', () => {
  it('names the item, size and shop', () =>
    expect(arrivalDraft({ category: 'Shirt', size: 'L', shop: 'Big shop' })).toBe('Hello! Good news from Big shop. The Shirt in size L you asked about is now in stock. Reply to this message and we will keep one aside for you.'));
  it('still reads well without item details', () =>
    expect(arrivalDraft({})).toContain('Good news from our shop. The item you asked about is now in stock.'));
});

describe('Customer number for the business inbox', () => {
  it('adds the India code to a 10-digit number', () => expect(toWhatsAppPhone('98765 43210')).toBe('919876543210'));
  it('keeps a number that already has a country code', () => expect(toWhatsAppPhone('+91 98765 43210')).toBe('919876543210'));
  it('rejects a number that is too short', () => expect(toWhatsAppPhone('12345')).toBeNull());
  it('rejects an empty value', () => expect(toWhatsAppPhone('')).toBeNull());
});
