import { describe, it, expect, vi } from 'vitest';
import { finishPasswordUpdate, boundedPasswordStep } from '../passwordUpdate';
describe('password update completion', () => {
  it('succeeds only after the server unlocks access', async () => {
    const unlock = vi.fn().mockResolvedValue({data:true,error:null});
    await expect(finishPasswordUpdate(async () => ({error:null}), unlock)).resolves.toBeUndefined();
    expect(unlock).toHaveBeenCalledOnce();
  });
  it('never unlocks when the password was rejected', async () => {
    const unlock = vi.fn();
    await expect(finishPasswordUpdate(async () => ({error:{message:'Too weak'}}), unlock)).rejects.toThrow('Too weak');
    expect(unlock).not.toHaveBeenCalled();
  });
  it('does not claim success when access is still locked', async () => {
    await expect(finishPasswordUpdate(async () => ({error:null}), async () => ({data:false,error:null}))).rejects.toThrow('still locked');
  });
  it('clears an endless wait and reports the uncertain outcome', async () => {
    vi.useFakeTimers();
    const pending = boundedPasswordStep(new Promise(() => {}), 'Check your connection', 15000);
    const assertion = expect(pending).rejects.toThrow('Check your connection');
    await vi.advanceTimersByTimeAsync(15000);
    await assertion;
    vi.useRealTimers();
  });
});
