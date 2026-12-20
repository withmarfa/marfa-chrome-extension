import { describe, expect, it, vi } from 'vitest';
import { SHIPPED } from './fixtures/types';
import type { Answers } from '../lib/messages';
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

  it('reads the chosen collections once and lets a missing one fall back to None', async () => {
    const kept = '01a28f80-63af-71a6-a2d6-116a69ebe48c';
    const gone = '01a28f80-63af-71a6-a2d6-116a69ebe48d';
    const bookmark = '01a28f80-63af-71a6-a2d6-116a69ebe48e';
    const POST = vi.fn((path: string, init: { body: { ids: string[] } }) => {
      expect(path).toBe('/items/bulk-get');
      expect(init.body.ids.toSorted()).toEqual([kept, gone, bookmark].toSorted());
      return Promise.resolve({
        data: {
          data: [
            { id: kept, type: 'core.collection' },
            { id: bookmark, type: 'core.bookmark' },
          ],
        },
        response: new Response(),
      });
    });
    const worker = {
      ...session(true),
      status: vi.fn(() => Promise.resolve({ state: 'none' as const })),
      withMarfa: vi.fn((use: (marfa: unknown) => unknown) =>
        use({
          GET: () =>
            Promise.resolve({
              data: { data: SHIPPED, next_cursor: null },
              response: new Response(),
            }),
          POST,
        }),
      ),
    };
    const sync = {
      get: vi.fn(() =>
        Promise.resolve({
          'kind.page': { collection: kept },
          'kind.article': { collection: kept },
          'kind.link': { collection: gone },
          'kind.image': { collection: bookmark },
        }),
      ),
      set: vi.fn(),
    };
    const kinds = (await answerer(worker as unknown as WorkerSession, { ...deps, sync })({
      kind: 'kinds',
    })) as Answers['kinds'];
    expect(POST).toHaveBeenCalledOnce();
    expect(kinds.page).toMatchObject({ collection: kept });
    expect(kinds.page).not.toHaveProperty('missingCollection');
    expect(kinds.link).toMatchObject({ collection: null, missingCollection: gone });
    expect(kinds.image).toMatchObject({ collection: null, missingCollection: bookmark });
  });

  it('asks nothing about collections when every kind saves to None', async () => {
    const POST = vi.fn();
    const worker = {
      ...session(true),
      status: vi.fn(() => Promise.resolve({ state: 'none' as const })),
      withMarfa: vi.fn((use: (marfa: unknown) => unknown) =>
        use({
          GET: () =>
            Promise.resolve({
              data: { data: SHIPPED, next_cursor: null },
              response: new Response(),
            }),
          POST,
        }),
      ),
    };
    await answerer(worker as unknown as WorkerSession, deps)({ kind: 'kinds' });
    expect(POST).not.toHaveBeenCalled();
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
