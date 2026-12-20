import { describe, expect, it, vi } from 'vitest';
import { SHIPPED } from './fixtures/types';
import { answerer, type WorkerDeps, type WorkerSession } from '../lib/worker';

const deps = { sync: { get: vi.fn(), set: vi.fn() }, readPage: vi.fn() } satisfies WorkerDeps;

function session(confirmed: boolean) {
  return {
    status: vi.fn(),
    begin: vi.fn(),
    finish: vi.fn(),
    loadUsername: vi.fn(),
    disconnect: vi.fn(() => Promise.resolve(confirmed)),
    withMarfa: vi.fn(),
  } satisfies WorkerSession;
}

describe('the worker’s answers', () => {
  it.each([true, false])('says whether Marfa confirmed a disconnect (%s)', async (confirmed) => {
    const worker = session(confirmed);
    expect(await answerer(worker, deps)({ kind: 'disconnect' })).toEqual({ confirmed });
    expect(worker.disconnect).toHaveBeenCalledWith();
  });

  it.each([true, false])(
    'forgets the address and says whether the old one confirmed (%s)',
    async (confirmed) => {
      const worker = session(confirmed);
      expect(await answerer(worker, deps)({ kind: 'change-address' })).toEqual({ confirmed });
      expect(worker.disconnect).toHaveBeenCalledWith({ forgetAddress: true });
    },
  );

  it('describes the kinds from Marfa’s types, the settings and what is granted', async () => {
    const worker = {
      ...session(true),
      status: vi.fn(() =>
        Promise.resolve({
          state: 'connected' as const,
          origin: 'https://marfa.example',
          username: 'ada',
          scope: 'core.bookmark:write',
        }),
      ),
      withMarfa: vi.fn((use: (marfa: unknown) => unknown) =>
        use({
          GET: (path: string) => {
            expect(path).toBe('/types');
            return Promise.resolve({
              data: { data: SHIPPED, next_cursor: null },
              response: new Response(),
            });
          },
        }),
      ),
    };
    const sync = {
      get: vi.fn(() => Promise.resolve({ 'kind.page': { type: 'acme.gone' } })),
      set: vi.fn(),
    };
    const kinds = await answerer(worker as unknown as WorkerSession, { ...deps, sync })({
      kind: 'kinds',
    });
    expect(kinds).toMatchObject({
      page: {
        type: { id: 'core.bookmark', canWrite: true },
        fallback: { from: 'acme.gone', reason: 'missing' },
      },
      article: { type: { id: 'core.media.article', canWrite: false } },
    });
  });

  it('reads the page in the tab it is asked about', async () => {
    const readPage = vi.fn(() => Promise.resolve({ readable: false as const }));
    const answer = await answerer(session(true), { ...deps, readPage })({
      kind: 'page-values',
      tabId: 4,
    });
    expect(answer).toEqual({ readable: false });
    expect(readPage).toHaveBeenCalledWith(4);
  });
});
