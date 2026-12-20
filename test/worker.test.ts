import { createClient } from '@withmarfa/client';
import { describe, expect, it, vi } from 'vitest';
import { fakeFetch, json, lookupMemory, MARFA, MemoryArea, type Handler } from './fakes';
import { SHIPPED } from './fixtures/types';
import { SignedOutError } from '../lib/session';
import { answerer, type WorkerDeps, type WorkerSession } from '../lib/worker';
import { WrittenText } from '../lib/written';
import { NO_SELECTION } from '../lib/selection';

const deps = {
  sync: { get: vi.fn(), set: vi.fn() },
  readPage: vi.fn(),
  showIcon: vi.fn(),
  image: vi.fn(),
  written: new WrittenText(new MemoryArea()),
  ...lookupMemory(),
} satisfies WorkerDeps;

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
      status: vi.fn(() =>
        Promise.resolve({ state: 'connected' as const, origin: MARFA, username: 'ada', scope: '' }),
      ),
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
    const kinds = await answerer(worker as unknown as WorkerSession, { ...deps, sync })({
      kind: 'kinds',
    });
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
      status: vi.fn(() =>
        Promise.resolve({ state: 'connected' as const, origin: MARFA, username: 'ada', scope: '' }),
      ),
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

  it('fetches the page’s picture from the tab it is asked about', async () => {
    const fetch = vi.fn(() =>
      Promise.resolve(new Response('png', { headers: { 'Content-Type': 'image/png' } })),
    );
    const image = vi.fn(() => ({
      fetch,
      inPage: vi.fn(),
      mayReach: vi.fn(() => Promise.resolve(true)),
      hasAccess: vi.fn(),
    }));
    const answer = await answerer(session(true), { ...deps, image })({
      kind: 'page-picture',
      tabId: 4,
      page: { image: 'https://example.com/cover.png', favicon: null },
    });
    expect(answer).toEqual({ base64: btoa('png'), type: 'image/png' });
    expect(image).toHaveBeenCalledWith(4);
    expect(fetch).toHaveBeenCalledWith('https://example.com/cover.png');
  });
});

const ID = '019b2f00-0000-7000-8000-000000000001';
const STORY = { address: 'https://example.com/story', canonical: null };

/** A connected worker over a Marfa that has `addresses`, finds `found` and answers the rest with `handle`. */
function connected(handle: Handler, found: unknown[] | (() => unknown[]) = []) {
  const { fetch, sent } = fakeFetch(async (request) => {
    const path = new URL(request.url).pathname;
    if (path === '/') return json({ features: ['addresses'] });
    if (path === '/types') return json({ data: SHIPPED, next_cursor: null });
    if (path === '/items/addresses') {
      const items = typeof found === 'function' ? found() : found;
      return json({ data: [{ address: 'x', normalized: 'x', items, more: false }] });
    }
    return handle(request);
  });
  const client = createClient({ baseUrl: MARFA, credential: 'token', fetch });
  const area = new MemoryArea();
  const worker = {
    ...session(true),
    status: vi.fn(() =>
      Promise.resolve({ state: 'connected' as const, origin: MARFA, username: 'ada', scope: '' }),
    ),
    withMarfa: vi.fn((use: (marfa: typeof client) => unknown) => use(client)),
  };
  const showIcon = vi.fn(() => Promise.resolve());
  const sync = {
    get: async (keys: string[]) =>
      Object.assign({}, ...(await Promise.all(keys.map((key) => area.get(key))))) as Record<
        string,
        unknown
      >,
    set: (items: Record<string, unknown>) => area.set(items),
  };
  const ask = answerer(worker as unknown as WorkerSession, {
    ...deps,
    sync,
    showIcon,
    ...lookupMemory(),
  });
  return { ask, sent, showIcon, area, worker };
}

function stored(type: string, state = 'active') {
  return json({
    item: { id: ID, type, version: 3, state, tier: 'library', properties: { url: STORY.address } },
    metadata: { item_id: ID, tags: ['work'], extensions: {} },
  });
}

const PAGE = {
  ...STORY,
  title: 'A story',
  description: null,
  author: null,
  published: null,
  image: null,
  language: null,
  siteName: null,
  favicon: null,
  selection: NO_SELECTION,
  article: { article: null, reason: 'empty' as const },
};

const DRAFT = {
  id: ID,
  note: '',
  tier: 'library' as const,
  collection: null,
  tags: [],
  articleText: false,
};

describe('the worker’s saving answers', () => {
  it('answers a page saved before with its details, and ticks the toolbar icon', async () => {
    const found = { id: ID, type: 'core.bookmark', title: null, state: 'active', fields: ['url'] };
    const { ask, showIcon } = connected(() => stored('core.bookmark'), [found]);
    const answer = await ask({ kind: 'lookup', tabId: 7, page: STORY });
    expect(answer).toMatchObject({ state: 'saved', page: { id: ID, version: 3, tags: ['work'] } });
    expect(showIcon).toHaveBeenCalledWith(7, STORY.address, 'saved');
  });

  it('remembers the type a new page was saved as, and ticks the icon', async () => {
    const { ask, showIcon, area } = connected(async (request) => {
      const body = (await request.json()) as { type: string };
      return stored(body.type);
    });
    expect(await ask({ kind: 'save-page', tabId: 7, page: PAGE, draft: DRAFT })).toMatchObject({
      existing: false,
    });
    expect(await area.get('typesUsed')).toEqual({ typesUsed: ['core.bookmark'] });
    expect(showIcon).toHaveBeenCalledWith(7, STORY.address, 'saved');
  });

  it('shows no tick when Try Again finds this save’s item in the Bin', async () => {
    const { ask, showIcon } = connected(async (request) => {
      if (request.method === 'GET') return stored('core.bookmark', 'trashed');
      const body = (await request.json()) as { type: string };
      return json({
        item: { id: ID, type: body.type, version: 3, state: 'trashed', properties: {} },
        metadata: { item_id: ID, tags: [], extensions: {} },
        acknowledged: true,
      });
    });
    expect(await ask({ kind: 'save-page', tabId: 7, page: PAGE, draft: DRAFT })).toMatchObject({
      existing: true,
      page: { state: 'trashed' },
    });
    expect(showIcon).toHaveBeenCalledWith(7, STORY.address, 'ready');
    expect(showIcon).not.toHaveBeenCalledWith(7, STORY.address, 'saved');
  });

  it('saves into no collection when the draft’s collection isn’t in this Marfa', async () => {
    const gone = '01a28f80-63af-71a6-a2d6-116a69ebe48d';
    const kept = '01a28f80-63af-71a6-a2d6-116a69ebe48c';
    const bodies: { edges?: unknown }[] = [];
    const { ask } = connected(async (request) => {
      if (new URL(request.url).pathname === '/items/bulk-get') {
        return json({ data: [{ id: kept, type: 'core.collection' }] });
      }
      const body = (await request.json()) as { type: string; edges?: unknown };
      bodies.push(body);
      return stored(body.type);
    });
    const draft = { ...DRAFT, collection: gone };
    const saved = await ask({ kind: 'save-page', tabId: 7, page: PAGE, draft });
    expect(bodies[0]?.edges).toBeUndefined();
    expect(saved).toMatchObject({ existing: false, page: { collection: null } });
    await ask({ kind: 'save-page', tabId: 7, page: PAGE, draft: { ...draft, collection: kept } });
    expect(bodies[1]?.edges).toEqual({ 'in-collection': [kept] });
  });

  it('makes one item when two saves of the same page with different drafts run at once', async () => {
    const OTHER = '019b2f00-0000-7000-8000-000000000002';
    const made: { id: string; type: string }[] = [];
    const { ask, sent } = connected(
      async (request) => {
        if (request.method === 'POST') {
          const body = (await request.json()) as { id: string; type: string };
          await new Promise((resolve) => setTimeout(resolve, 20));
          made.push({ id: body.id, type: body.type });
        }
        const item = made[0] ?? { id: ID, type: 'core.bookmark' };
        return json({
          item: { ...item, version: 1, state: 'active', tier: 'library', properties: {} },
          metadata: { item_id: item.id, tags: [], extensions: {} },
        });
      },
      () => made.map((item) => ({ ...item, title: null, state: 'active', fields: ['url'] })),
    );
    const draft = (id: string) => ({ ...DRAFT, id });
    const [first, second] = await Promise.all([
      ask({ kind: 'save-page', tabId: 7, page: PAGE, draft: draft(ID) }),
      ask({
        kind: 'save-page',
        tabId: 7,
        page: { ...PAGE, address: `${STORY.address}#part-two` },
        draft: draft(OTHER),
      }),
    ]);
    expect(sent.filter((request) => new URL(request.url).pathname === '/items')).toHaveLength(1);
    expect(first).toMatchObject({ existing: false, page: { id: ID } });
    expect(second).toMatchObject({ existing: true, page: { id: ID } });
  });

  it('clears the tick on Move to Bin and puts it back on Undo', async () => {
    const { ask, showIcon } = connected((request) =>
      request.url.endsWith('/restore') ? stored('core.bookmark') : json({ ok: true }),
    );
    expect(await ask({ kind: 'bin', tabId: 7, address: STORY.address, id: ID })).toEqual({
      ids: [ID],
    });
    expect(showIcon).toHaveBeenLastCalledWith(7, STORY.address, 'ready');
    await ask({ kind: 'restore', tabId: 7, address: STORY.address, ids: [ID] });
    expect(showIcon).toHaveBeenLastCalledWith(7, STORY.address, 'saved');
  });

  it('finishes a save the popup no longer waits for', async () => {
    let answer!: () => void;
    const reply = new Promise<void>((resolve) => (answer = resolve));
    const { ask, sent } = connected(async (request) => {
      await reply;
      return stored(((await request.json()) as { type: string }).type);
    });
    const page = { address: STORY.address, title: 'A link' };
    const saving = ask({
      kind: 'save-link',
      link: { address: STORY.address, text: null },
      page,
      id: ID,
    });
    // The popup closing drops its side of the message; nothing here cancels the request.
    answer();
    await expect(saving).resolves.toMatchObject({ id: ID });
    expect(sent.filter((request) => request.method === 'POST')).toHaveLength(1);
  });

  it('runs edits to one item in the order they arrive, however long each takes to start', async () => {
    let version = 3;
    const tiers: string[] = [];
    const { ask, worker } = connected(async (request) => {
      const body = (await request.json()) as { tier: string };
      tiers.push(body.tier);
      return json({
        item: {
          id: ID,
          type: 'core.bookmark',
          version: ++version,
          state: 'active',
          tier: body.tier,
        },
      });
    });
    worker.status.mockImplementationOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return { state: 'connected' as const, origin: MARFA, username: 'ada', scope: '' };
    });
    const edit = (tier: 'feed' | 'library') =>
      ask({
        kind: 'edit-page',
        edit: {
          id: ID,
          version: 3,
          type: 'core.bookmark',
          change: { field: 'tier', tier },
          page: PAGE,
        },
      });
    await Promise.all([edit('feed'), edit('library')]);
    expect(tiers).toEqual(['feed', 'library']);
  });

  it('says signed out, and sends nothing, while not connected', async () => {
    const worker = {
      ...session(true),
      status: vi.fn(() => Promise.resolve({ state: 'lapsed' as const, origin: MARFA })),
    };
    await expect(
      answerer(worker as unknown as WorkerSession, deps)({ kind: 'tags' }),
    ).rejects.toBeInstanceOf(SignedOutError);
    expect(worker.withMarfa).not.toHaveBeenCalled();
  });
});

describe('what Settings asks the worker', () => {
  function marfa(answers: Record<string, unknown>) {
    const GET = vi.fn((path: string) => {
      expect(Object.keys(answers)).toContain(path);
      return Promise.resolve({ data: answers[path], response: new Response() });
    });
    return {
      worker: {
        ...session(true),
        status: vi.fn(() =>
          Promise.resolve({
            state: 'connected' as const,
            origin: 'https://marfa.example',
            username: 'ada',
            scope: 'core.bookmark:write',
          }),
        ),
        withMarfa: vi.fn((use: (client: unknown) => unknown) => use({ GET })),
      } as unknown as WorkerSession,
    };
  }

  it('changes a kind’s type, keeps the field choices that still fit, and saves it', async () => {
    const { worker } = marfa({ '/types': { data: SHIPPED, next_cursor: null } });
    const set = vi.fn(() => Promise.resolve());
    const sync = {
      get: vi.fn(() =>
        Promise.resolve({
          'kind.link': {
            type: 'core.bookmark',
            fields: { description: { fixed: 'Later' }, site_name: { fixed: 'Web' } },
          },
        }),
      ),
      set,
    };
    const kinds = await answerer(worker, { ...deps, sync })({
      kind: 'set-type',
      of: 'link',
      type: 'core.media.article',
    });
    expect(kinds.link.type).toMatchObject({ id: 'core.media.article' });
    expect(set).toHaveBeenCalledWith({
      'kind.link': expect.objectContaining({
        type: 'core.media.article',
        fields: { description: { fixed: 'Later' } },
      }) as unknown,
    });
  });

  it.each([
    ['highlight', 'core.bookmark'],
    ['image', 'core.bookmark'],
    ['page', 'core.media.series'],
    ['page', 'acme.gone'],
  ] as const)('refuses to save %s as %s', async (of, type) => {
    const { worker } = marfa({ '/types': { data: SHIPPED, next_cursor: null } });
    const set = vi.fn();
    const sync = { get: vi.fn(() => Promise.resolve({})), set };
    await expect(
      answerer(worker, { ...deps, sync })({ kind: 'set-type', of, type }),
    ).rejects.toThrow();
    expect(set).not.toHaveBeenCalled();
  });
});
