import { describe, expect, it, vi } from 'vitest';
import { answerer, type WorkerSession } from '../lib/worker';

function session(confirmed: boolean) {
  return {
    status: vi.fn(),
    begin: vi.fn(),
    finish: vi.fn(),
    loadUsername: vi.fn(),
    disconnect: vi.fn(() => Promise.resolve(confirmed)),
  } satisfies WorkerSession;
}

describe('the worker’s answers', () => {
  it.each([true, false])('says whether Marfa confirmed a disconnect (%s)', async (confirmed) => {
    const worker = session(confirmed);
    expect(await answerer(worker)({ kind: 'disconnect' })).toEqual({ confirmed });
    expect(worker.disconnect).toHaveBeenCalledWith();
  });

  it.each([true, false])(
    'forgets the address and says whether the old one confirmed (%s)',
    async (confirmed) => {
      const worker = session(confirmed);
      expect(await answerer(worker)({ kind: 'change-address' })).toEqual({ confirmed });
      expect(worker.disconnect).toHaveBeenCalledWith({ forgetAddress: true });
    },
  );
});
