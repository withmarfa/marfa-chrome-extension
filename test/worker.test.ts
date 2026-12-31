import { createClient } from '@withmarfa/client';
import { describe, expect, it, vi } from 'vitest';
import { fakeFetch, itemStore, json, lookupMemory, MARFA, MemoryArea, type Handler } from './fakes';
import { SHIPPED } from './fixtures/types';
import { SignedOutError } from '../lib/session';
import { ShownPages } from '../lib/shown-pages';
import { answerer, type WorkerDeps, type WorkerSession } from '../lib/worker';
import { WrittenText } from '../lib/written';
import { NO_SELECTION } from '../lib/selection';
import { DEFAULT_HIGHLIGHTS } from '../lib/settings';

const deps = {
  sync: { get: vi.fn(), set: vi.fn() },
  readPage: vi.fn(),
  showIcon: vi.fn(),
  paint: vi.fn(() => Promise.resolve()),
  paintSamePage: vi.fn(() => Promise.resolve()),
  image: vi.fn(),
  written: new WrittenText(new MemoryArea()),
  shownPages: new ShownPages(new MemoryArea()),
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
    await answerer(session(true), { ...deps, readPage })({
      kind: 'page-values',
      tabId: 4,
      article: false,
    });
    expect(readPage).toHaveBeenLastCalledWith(4, { article: false });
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
const ON_PAGE = { highlights: DEFAULT_HIGHLIGHTS, highlightKind: true };
const STORY = { address: 'https://example.com/story', canonical: null };

/** A connected worker over a Marfa that has `addresses`, finds `found` and answers the rest with `handle`. */
function connected(
  handle: Handler,
  found: unknown[] | (() => unknown[]) = [],
  more: Partial<WorkerDeps> = {},
) {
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
    shownPages: new ShownPages(new MemoryArea()),
    ...lookupMemory(),
    ...more,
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
  highlight: '0193a0b4-0000-7000-8000-0000000000ee',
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
    const { ask, showIcon } = connected((request) => {
      if (request.url.endsWith('/restore')) return stored('core.bookmark');
      if (new URL(request.url).pathname === '/items') return json({ data: [], next_cursor: null });
      return request.method === 'GET' ? stored('core.bookmark', 'trashed') : json({ ok: true });
    });
    expect(await ask({ kind: 'bin', tabId: 7, address: STORY.address, id: ID })).toEqual({
      ids: [ID],
    });
    expect(showIcon).toHaveBeenLastCalledWith(7, STORY.address, 'ready');
    await ask({ kind: 'restore', tabId: 7, address: STORY.address, ids: [ID] });
    expect(showIcon).toHaveBeenLastCalledWith(7, STORY.address, 'saved');
  });

  it('moves the highlights still out of the Bin with Try Again, and not the page again', async () => {
    const store = itemStore();
    store.put({ id: ID, type: 'core.bookmark', state: 'trashed', properties: {} });
    const left = '019b2f00-0000-7000-8000-0000000000a1';
    store.put({
      id: left,
      type: 'core.highlight',
      properties: { exact: 'A story' },
      edges: {
        'excerpt-of': {
          data: [{ type: 'excerpt-of', from_id: left, to_id: ID }],
          next_cursor: null,
        },
      },
    });
    const { ask } = connected(store.handler);
    expect(
      await ask({ kind: 'bin', tabId: 7, address: STORY.address, id: ID, rest: true }),
    ).toEqual({ ids: [left] });
    expect(store.items.get(left)?.state).toBe('trashed');
  });

  it('has the tab paint its highlights again after a save, a move to the Bin and an undo', async () => {
    const paint = vi.fn(() => Promise.resolve());
    const { ask } = connected(
      (request) => {
        if (request.url.endsWith('/restore')) return stored('core.bookmark');
        if (new URL(request.url).pathname === '/items' && request.method === 'GET') {
          return json({ data: [], next_cursor: null });
        }
        return request.method === 'GET'
          ? stored('core.bookmark', 'trashed')
          : stored('core.bookmark');
      },
      [],
      { paint },
    );
    await ask({ kind: 'save-page', tabId: 7, page: PAGE, draft: DRAFT });
    expect(paint).toHaveBeenLastCalledWith(7);
    await ask({ kind: 'bin', tabId: 8, address: STORY.address, id: ID });
    expect(paint).toHaveBeenLastCalledWith(8);
    await ask({ kind: 'restore', tabId: 9, address: STORY.address, ids: [ID] });
    expect(paint).toHaveBeenLastCalledWith(9);
  });

  it('has the tab paint a saved page’s highlights when the popup finds it, and nothing for a new page', async () => {
    const paint = vi.fn(() => Promise.resolve());
    const found = { id: ID, type: 'core.bookmark', title: null, state: 'active', fields: ['url'] };
    await connected(() => stored('core.bookmark'), [found], { paint }).ask({
      kind: 'lookup',
      tabId: 7,
      page: STORY,
    });
    expect(paint).toHaveBeenCalledWith(7);
    paint.mockClear();
    await connected(() => stored('core.bookmark'), [], { paint }).ask({
      kind: 'lookup',
      tabId: 7,
      page: STORY,
    });
    expect(paint).not.toHaveBeenCalled();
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

describe('what a content script may ask', () => {
  const OTHER = '019b2f00-0000-7000-8000-00000000bbbb';
  const TAB = { tabId: 7, url: `${STORY.address}#notes`, document: 'a-document' };
  const quote = { exact: 'A story', prefix: '', suffix: ' told', start: 0, end: 7 };

  function highlight(at: string, page: string) {
    return {
      id: at,
      type: 'core.highlight',
      properties: { text: 'A story', exact: 'A story', color: 'yellow' },
      edges: {
        'excerpt-of': {
          data: [{ type: 'excerpt-of', from_id: at, to_id: page }],
          next_cursor: null,
        },
      },
    };
  }

  function onPage({
    saved = true,
    address = STORY.address,
    more = {},
  }: { saved?: boolean; address?: string; more?: Partial<WorkerDeps> } = {}) {
    const store = itemStore();
    store.put({ id: ID, type: 'core.bookmark', properties: { url: STORY.address } });
    store.put({ id: OTHER, type: 'core.bookmark', properties: { url: 'https://other.example/' } });
    const ours = store.put(highlight('019b2f00-0000-7000-8000-000000000011', ID));
    const theirs = store.put(highlight('019b2f00-0000-7000-8000-000000000022', OTHER));
    const found = saved
      ? [{ id: ID, type: 'core.bookmark', title: null, state: 'active', fields: ['url'] }]
      : [];
    const readPage = vi.fn(() =>
      Promise.resolve({ readable: true as const, page: { ...PAGE, address } }),
    );
    const worker = connected(store.handler, found, { readPage, ...more });
    const writes = () =>
      worker.sent.filter(
        (request) => request.method !== 'GET' && !request.url.endsWith('/items/addresses'),
      );
    return { ...worker, store, ours, theirs, readPage, writes };
  }

  it('lists the highlights of the saved page the tab shows, and nothing for a page not saved', async () => {
    const { ask, ours, readPage } = onPage();
    expect(await ask({ kind: 'page-highlights' }, TAB)).toMatchObject({
      saved: true,
      highlights: [{ id: ours.id }],
    });
    expect(readPage).toHaveBeenCalledWith(7, { article: false, selection: false });
    expect(await onPage({ saved: false }).ask({ kind: 'page-highlights' }, TAB)).toEqual({
      settings: ON_PAGE,
      saved: false,
    });
  });

  it('says when it can no longer read the page, rather than that the page isn’t saved', async () => {
    const readPage = () => Promise.resolve({ readable: false as const });
    const { ask } = onPage({ more: { readPage } });
    expect(await ask({ kind: 'page-highlights' }, TAB)).toEqual({
      settings: ON_PAGE,
      saved: false,
      unreadable: true,
    });
  });

  it('answers nothing for a tab that has gone to another page since it asked', async () => {
    const { ask, sent } = onPage({ address: 'https://example.com/next' });
    expect(await ask({ kind: 'page-highlights' }, TAB)).toEqual({
      settings: ON_PAGE,
      saved: false,
    });
    expect(sent.some((request) => request.url.includes('/items/addresses'))).toBe(false);
  });

  it('makes a highlight of the page the tab shows, and none on a page not saved', async () => {
    const made = { id: '019b2f00-0000-7000-8000-000000000033', quote, text: 'A story' };
    const { ask, store } = onPage();
    expect(await ask({ kind: 'add-highlight', highlight: made }, TAB)).toMatchObject({
      id: made.id,
    });
    expect(store.items.get(made.id)?.edges['excerpt-of']?.data[0]?.to_id).toBe(ID);
    const unsaved = onPage({ saved: false });
    await expect(unsaved.ask({ kind: 'add-highlight', highlight: made }, TAB)).rejects.toThrow();
    expect(unsaved.writes()).toEqual([]);
  });

  it('saves the selection’s Markdown when the page’s selection is still the quote sent', async () => {
    const made = { id: '019b2f00-0000-7000-8000-000000000044', quote, text: 'A story' };
    const { ask, store, readPage } = onPage();
    readPage.mockImplementation(() =>
      Promise.resolve({
        readable: true as const,
        page: { ...PAGE, selection: { quote, text: '**A story**' } },
      }),
    );
    await ask({ kind: 'add-highlight', highlight: made }, TAB);
    expect(readPage).toHaveBeenLastCalledWith(7, { article: false, selection: true });
    expect(store.items.get(made.id)?.properties.text).toBe('**A story**');
  });

  it('saves the text sent when the page’s selection has moved on', async () => {
    const made = { id: '019b2f00-0000-7000-8000-000000000055', quote, text: 'A story' };
    const { ask, store, readPage } = onPage();
    const elsewhere = { ...quote, start: 40, end: 47 };
    readPage.mockImplementation(() =>
      Promise.resolve({
        readable: true as const,
        page: { ...PAGE, selection: { quote: elsewhere, text: '**Not this**' } },
      }),
    );
    await ask({ kind: 'add-highlight', highlight: made }, TAB);
    expect(store.items.get(made.id)?.properties.text).toBe('A story');
  });

  it('refuses a new highlight whose ID is another page’s highlight', async () => {
    const { ask, store, theirs } = onPage();
    const before = structuredClone(theirs);
    const forged = { id: theirs.id, quote, text: 'Changed' };
    await expect(ask({ kind: 'add-highlight', highlight: forged }, TAB)).rejects.toThrow();
    expect(store.items.get(theirs.id)).toEqual(before);
  });

  it('refuses to change or delete another page’s highlight, or the page itself', async () => {
    const { ask, theirs, writes } = onPage();
    await ask({ kind: 'page-highlights' }, TAB);
    const change = { field: 'note' as const, note: 'Mine now' };
    for (const target of [theirs.id, OTHER, ID]) {
      await expect(ask({ kind: 'change-highlight', id: target, change }, TAB)).rejects.toThrow();
      await expect(ask({ kind: 'delete-highlight', id: target }, TAB)).rejects.toThrow();
    }
    expect(writes()).toEqual([]);
  });

  it('changes and deletes a highlight of the page the tab shows', async () => {
    const { ask, store, ours } = onPage();
    await ask({ kind: 'page-highlights' }, TAB);
    const change = { field: 'color' as const, color: 'pink' as const };
    expect(await ask({ kind: 'change-highlight', id: ours.id, change }, TAB)).toEqual({
      version: 2,
      type: 'core.highlight',
    });
    expect(store.items.get(ours.id)?.properties.color).toBe('pink');
    expect(await ask({ kind: 'delete-highlight', id: ours.id }, TAB)).toBeNull();
    expect(store.items.get(ours.id)?.state).toBe('trashed');
  });

  describe('once the page has moved the tab in place', () => {
    const MOVED = { ...TAB, url: 'https://example.com/next' };
    const change = { field: 'note' as const, note: 'Read by the sea' };
    /** A worker started afresh, with only what an earlier one kept in `chrome.storage.session`. */
    const restarted = (area: MemoryArea) => onPage({ more: { shownPages: new ShownPages(area) } });

    it('still changes and deletes a highlight of a page the document showed, after a restart too', async () => {
      const area = new MemoryArea();
      await restarted(area).ask({ kind: 'page-highlights' }, TAB);
      const { ask, store, ours } = restarted(area);
      await ask({ kind: 'change-highlight', id: ours.id, change }, MOVED);
      expect(store.items.get(ours.id)?.properties.note).toBe('Read by the sea');
      await ask({ kind: 'delete-highlight', id: ours.id }, MOVED);
      expect(store.items.get(ours.id)?.state).toBe('trashed');
    });

    it('refuses a highlight of a page the document never showed, a page item, and a new highlight', async () => {
      const { ask, theirs, writes } = restarted(new MemoryArea());
      await ask({ kind: 'page-highlights' }, TAB);
      for (const id of [theirs.id, OTHER, ID]) {
        await expect(ask({ kind: 'change-highlight', id, change }, MOVED)).rejects.toThrow();
        await expect(ask({ kind: 'delete-highlight', id }, MOVED)).rejects.toThrow();
      }
      const made = { id: '019b2f00-0000-7000-8000-000000000077', quote, text: 'A story' };
      await expect(ask({ kind: 'add-highlight', highlight: made }, MOVED)).rejects.toThrow();
      expect(writes()).toEqual([]);
    });

    it('refuses another document, in the same tab or another, before reading the highlight', async () => {
      const { ask, sent, ours } = restarted(new MemoryArea());
      await ask({ kind: 'page-highlights' }, TAB);
      sent.length = 0;
      for (const tab of [
        { ...MOVED, document: 'another-document' },
        { ...MOVED, tabId: 8 },
      ]) {
        await expect(ask({ kind: 'delete-highlight', id: ours.id }, tab)).rejects.toThrow();
      }
      expect(sent.filter((request) => request.url.includes(ours.id))).toEqual([]);
    });
  });

  it('has the page’s other tabs paint again after each highlight it writes, not after a refusal', async () => {
    const paintSamePage = vi.fn(() => Promise.resolve());
    const { ask, ours, theirs } = onPage({ more: { paintSamePage } });
    const made = { id: '019b2f00-0000-7000-8000-000000000066', quote, text: 'A story' };
    await ask({ kind: 'add-highlight', highlight: made }, TAB);
    await ask(
      { kind: 'change-highlight', id: ours.id, change: { field: 'note', note: 'Why' } },
      TAB,
    );
    await ask({ kind: 'delete-highlight', id: ours.id }, TAB);
    expect(paintSamePage.mock.calls).toEqual([[TAB], [TAB], [TAB]]);
    paintSamePage.mockClear();
    await expect(ask({ kind: 'delete-highlight', id: theirs.id }, TAB)).rejects.toThrow();
    expect(paintSamePage).not.toHaveBeenCalled();
  });

  it('refuses what is not a highlight’s change, before asking Marfa anything', async () => {
    const { ask, sent, ours } = onPage();
    const tier = { field: 'tier', tier: 'feed' } as unknown as { field: 'note'; note: string };
    await expect(
      ask({ kind: 'change-highlight', id: ours.id, change: tier }, TAB),
    ).rejects.toThrow();
    const red = { id: ID, quote, text: 'A story', color: 'red' } as unknown as {
      id: string;
      quote: typeof quote;
      text: string;
    };
    await expect(ask({ kind: 'add-highlight', highlight: red }, TAB)).rejects.toThrow();
    expect(sent).toEqual([]);
  });

  it.each([{ kind: 'page-highlights' as const }, { kind: 'delete-highlight' as const, id: ID }])(
    'refuses $kind with no tab, as from one of the extension’s pages',
    async (request) => {
      const { ask, sent } = onPage();
      await expect(ask(request)).rejects.toThrow();
      expect(sent).toEqual([]);
    },
  );
});

describe('the selection the popup’s Save carries', () => {
  const quote = { exact: 'A story', prefix: '', suffix: ' told', start: 0, end: 7 };
  const SELECTED = { ...PAGE, selection: { quote, text: '**A story**' } };

  function highlightsIn(store: ReturnType<typeof itemStore>) {
    return [...store.items.values()].filter((item) => item.type === 'core.highlight');
  }

  it('becomes a highlight of the page, once however often Save is sent', async () => {
    const store = itemStore();
    const { ask } = connected(store.handler);
    const draft = { ...DRAFT, tier: 'feed' as const };
    expect(await ask({ kind: 'save-page', tabId: 7, page: SELECTED, draft })).not.toHaveProperty(
      'afterSaveFailed',
    );
    await ask({ kind: 'save-page', tabId: 7, page: SELECTED, draft });
    const [made, ...more] = highlightsIn(store);
    expect(more).toEqual([]);
    expect(made).toMatchObject({
      id: DRAFT.highlight,
      tier: 'feed',
      properties: { text: '**A story**', exact: 'A story', suffix: ' told', color: 'yellow' },
      edges: { 'excerpt-of': { data: [{ to_id: ID }] } },
    });
  });

  it('becomes a highlight of a page saved already', async () => {
    const store = itemStore();
    store.put({ id: ID, type: 'core.bookmark', properties: { url: STORY.address } });
    const found = [
      { id: ID, type: 'core.bookmark', title: null, state: 'active', fields: ['url'] },
    ];
    const { ask } = connected(store.handler, found);
    const other = { ...DRAFT, id: '019b2f00-0000-7000-8000-000000000002' };
    expect(await ask({ kind: 'save-page', tabId: 7, page: SELECTED, draft: other })).toMatchObject({
      existing: true,
      page: { id: ID },
    });
    expect(highlightsIn(store)).toMatchObject([{ id: DRAFT.highlight }]);
  });

  it('answers the highlight already made at the same quote and place, as after a lost answer', async () => {
    const store = itemStore();
    const { ask } = connected(store.handler);
    await ask({ kind: 'save-page', tabId: 7, page: SELECTED, draft: DRAFT });
    const again = { ...DRAFT, highlight: '019b2f00-0000-7000-8000-000000000003' };
    await ask({ kind: 'save-page', tabId: 7, page: SELECTED, draft: again });
    expect(highlightsIn(store).map((item) => item.id)).toEqual([DRAFT.highlight]);
    const elsewhere = {
      ...SELECTED,
      selection: { quote: { ...quote, start: 40, end: 47 }, text: 'A story' },
    };
    await ask({ kind: 'save-page', tabId: 7, page: elsewhere, draft: again });
    expect(highlightsIn(store).map((item) => item.id)).toEqual([DRAFT.highlight, again.highlight]);
  });

  it('leaves the page saved, and says so, when the highlight can’t be made', async () => {
    const store = itemStore();
    const { ask } = connected(async (request) => {
      const body =
        request.method === 'POST' ? ((await request.clone().json()) as { type?: string }) : {};
      return body.type === 'core.highlight' ? json({}, 503) : store.handler(request);
    });
    expect(await ask({ kind: 'save-page', tabId: 7, page: SELECTED, draft: DRAFT })).toMatchObject({
      existing: false,
      afterSaveFailed: { kind: 'unreachable' },
    });
    expect(store.items.get(ID)?.state).toBe('active');
  });

  it('becomes nothing while the Highlight kind is off', async () => {
    const store = itemStore();
    const { ask, area } = connected(store.handler);
    await area.set({ 'kind.highlight': { enabled: false } });
    expect(
      await ask({ kind: 'save-page', tabId: 7, page: SELECTED, draft: DRAFT }),
    ).not.toHaveProperty('afterSaveFailed');
    expect(highlightsIn(store)).toEqual([]);
  });
});
