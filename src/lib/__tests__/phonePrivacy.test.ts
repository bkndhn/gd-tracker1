import { describe, expect, it } from 'vitest';
import { isMaskedPhone, maskedPhoneDisplay } from '../phonePrivacy';

describe('customer phone privacy', () => {
  it('preserves the server mask without treating visible digits as a number', () => {
    expect(isMaskedPhone('98••• ••210')).toBe(true);
    expect(maskedPhoneDisplay('98••• ••210')).toBe('+91 98••• ••210');
  });
  it('masks complete numbers by default', () => {
    expect(maskedPhoneDisplay('9876543210')).toBe('+91 98••• ••210');
    expect(maskedPhoneDisplay('+91 9876543210')).toBe('+91 98••• ••210');
  });
  it('does not reveal short values through the masking fallback', () => {
    expect(maskedPhoneDisplay('1234')).toBe('••• ••');
  });
});