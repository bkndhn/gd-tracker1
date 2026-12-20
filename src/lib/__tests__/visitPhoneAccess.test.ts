import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rpc, from, fields, range } = vi.hoisted(() => {
  const fields = [{ id: 'phone-field', name: 'Phone', field_type: 'phone', is_visible: true }];
  const range = vi.fn();
  return { rpc: vi.fn(() => ({ range })), from: vi.fn(), fields, range };
});

vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc, from } }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: vi.fn() }));
import { fetchCustomValueIndex } from '@/hooks/useEntryCustomValues';

describe('visit phone reads', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    from.mockImplementation((table: string) => {
      if (table === 'gd_entry_custom_values') throw new Error('Raw phone read forbidden');
      const chain: any = {};
      for (const method of ['select', 'or', 'is', 'eq', 'in']) chain[method] = () => chain;
      chain.order = () => Promise.resolve({ data: table === 'custom_fields' ? fields : [], error: null });
      return chain;
    });
  });
  it('uses the checked server lookup and preserves staff masks', async () => {
    range.mockResolvedValue({ data: [{ gd_entry_id: 'visit', custom_field_id: 'phone-field', custom_field_option_id: null, value: '98••• ••210' }], error: null });
    const index = await fetchCustomValueIndex(['visit']);
    expect(rpc).toHaveBeenCalledWith('get_visit_custom_values', { _entry_ids: ['visit'], _field_ids: ['phone-field'] });
    expect(index.valuesByEntry.visit['phone-field']).toBe('98••• ••210');
    expect(from).not.toHaveBeenCalledWith('gd_entry_custom_values');
  });
  it('fails closed when the server denies access', async () => {
    range.mockResolvedValue({ data: null, error: new Error('Active account required') });
    await expect(fetchCustomValueIndex(['visit'])).rejects.toThrow('Active account required');
  });
});