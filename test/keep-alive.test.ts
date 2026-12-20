import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keptAlive } from '../lib/keep-alive';

describe('keptAlive', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('calls the API every 20 seconds until the work is done, and answers its value', async () => {
    const ping = vi.fn(() => Promise.resolve());
    const work = Promise.withResolvers<string>();
    const kept = keptAlive(() => work.promise, ping);
    await vi.advanceTimersByTimeAsync(65_000);
    expect(ping).toHaveBeenCalledTimes(3);
    work.resolve('saved');
    await expect(kept).resolves.toBe('saved');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(ping).toHaveBeenCalledTimes(3);
  });

  it('stops when the work fails, and passes the failure on', async () => {
    const ping = vi.fn(() => Promise.reject(new Error('no worker')));
    const work = Promise.withResolvers<string>();
    const kept = keptAlive(() => work.promise, ping);
    await vi.advanceTimersByTimeAsync(20_000);
    work.reject(new Error('unreachable'));
    await expect(kept).rejects.toThrow('unreachable');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(ping).toHaveBeenCalledTimes(1);
  });
});
