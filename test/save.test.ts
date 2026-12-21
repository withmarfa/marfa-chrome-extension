import { describe, expect, it, vi } from 'vitest';
import type { PageValues } from '../lib/page-values';
import {
  binPage,
  readSaved,
  restoreItems,
  saveImage,
  saveLink,
  savePage,
  type PageDraft,
  type SaveContext,
} from '../lib/save';
import { defaultKind, type Settings, DEFAULT_HIGHLIGHTS } from '../lib/settings';
import { KINDS, type Kind } from '../lib/sources';
import { ProblemError } from '../lib/problems';
import { typeCatalog } from '../lib/types';
import { Editor } from '../lib/edit';
import { WrittenText } from '../lib/written';
import { json, lookupMemory, MARFA, MemoryArea, testMarfa, type Handler } from './fakes';
import { SHIPPED } from './fixtures/types';
import { NO_SELECTION } from '../lib/selection';

const ID = '019b2f00-0000-7000-8000-000000000001';
const COLLECTION = '019b2f00-0000-7000-8000-00000000c011';

const settings: Settings = {
  kinds: Object.fromEntries(KINDS.map((kind) => [kind, defaultKind(kind)])) as Record<
    Kind,
    ReturnType<typeof defaultKind>
  >,
  articleText: false,
  highlights: DEFAULT_HIGHLIGHTS,
};

function context(): SaveContext {
  return {
    settings,
    catalog: typeCatalog(SHIPPED),
    collections: new Set(),
    typesUsed: [],
    written: new WrittenText(new MemoryArea()),
    ...lookupMemory(),
  };
}

const PAGE: PageValues = {
  address: 'https://www.example.com/story?utm_source=feed',
  canonical: 'https://example.com/story',
  title: 'A story',
  description: null,
  author: null,
  published: null,
  image: null,
  language: null,
  siteName: null,
  favicon: null,
  selection: NO_SELECTION,
  article: { article: { markdown: 'Once upon a time.', wordCount: 4 } },
};

const DRAFT: PageDraft = {
  id: ID,
  highlight: '0193a0b4-0000-7000-8000-0000000000ee',
  note: ' Read on the train ',
  tier: 'feed',
  collection: COLLECTION,
  tags: ['to read'],
  articleText: false,
};

function created(body: Record<string, unknown>, status = 201) {
  return json(
    {
      item: {
        id: body.id,
        type: body.type,
        version: 1,
        state: 'active',
        tier: body.tier,
        properties: body.properties,
        created_at: '2026-12-20T18:00:00Z',
      },
      metadata: { item_id: body.id, tags: body.tags ?? [], extensions: {} },
    },
    status,
  );
}

/** Marfa with `addresses`, nothing saved, and `handle` for everything else. */
function marfaWith(handle: Handler, found: unknown[] = []) {
  return testMarfa(async (request) => {
    const path = new URL(request.url).pathname;
    if (path === '/') return json({ features: ['addresses'] });
    if (path === '/items/addresses') {
      return json({ data: [{ address: 'x', normalized: 'x', items: found, more: false }] });
    }
    return handle(request);
  });
}

function writes(marfa: ReturnType<typeof testMarfa>) {
  return marfa.sent.filter(
    (request) => request.method !== 'GET' && !request.url.endsWith('/items/addresses'),
  );
}

describe('savePage', () => {
  it('creates the page in one request, with its tier, collection and tags', async () => {
    const marfa = marfaWith(async (request) => created((await request.json()) as never));
    const saved = await savePage(marfa, PAGE, DRAFT, context(), new Editor());
    expect(writes(marfa)).toHaveLength(1);
    expect(await writes(marfa)[0]?.json()).toEqual({
      id: ID,
      type: 'core.bookmark',
      tier: 'feed',
      tags: ['to read'],
      edges: { 'in-collection': [COLLECTION] },
      properties: {
        url: 'https://example.com/story',
        title: 'A story',
        notes: 'Read on the train',
      },
    });
    expect(saved).toEqual({
      existing: false,
      kind: 'page',
      skipped: [],
      page: {
        id: ID,
        version: 1,
        type: 'core.bookmark',
        state: 'active',
        tier: 'feed',
        note: 'Read on the train',
        collection: COLLECTION,
        tags: ['to read'],
        articleText: false,
        savedAt: '2026-12-20T18:00:00Z',
      },
    });
  });

  it('saves an Article with its text when Article text is on, and records the text it wrote', async () => {
    const marfa = marfaWith(async (request) => created((await request.json()) as never));
    const saving = context();
    const saved = await savePage(
      marfa,
      PAGE,
      { ...DRAFT, articleText: true },
      saving,
      new Editor(),
    );
    expect(await saving.written.isOwn(ID, { body: 'Once upon a time.' })).toBe(true);
    expect(await writes(marfa)[0]?.json()).toMatchObject({
      type: 'core.media.article',
      properties: { body: 'Once upon a time.', word_count: 4 },
    });
    expect(saved).toMatchObject({ kind: 'article', page: { articleText: true } });
  });

  it('saves a Bookmark when Article text is on but the page has no article', async () => {
    const marfa = marfaWith(async (request) => created((await request.json()) as never));
    const plain = { ...PAGE, article: { article: null, reason: 'empty' as const } };
    const saving = context();
    await savePage(marfa, plain, { ...DRAFT, articleText: true }, saving, new Editor());
    expect(await saving.written.isOwn(ID, { body: 'Once upon a time.' })).toBe(false);
    expect(await writes(marfa)[0]?.json()).toMatchObject({ type: 'core.bookmark' });
  });

  it('saves a new item when the page is only in the Bin', async () => {
    const binned = {
      id: 'old',
      type: 'core.bookmark',
      title: null,
      state: 'trashed',
      fields: ['url'],
    };
    const marfa = marfaWith(async (request) => created((await request.json()) as never), [binned]);
    const saved = await savePage(marfa, PAGE, DRAFT, context(), new Editor());
    expect(saved).toMatchObject({ existing: false, page: { id: ID } });
  });

  it('sends the same ID again after Marfa became unreachable, so Marfa answers the item it made', async () => {
    let reachable = false;
    const ids: unknown[] = [];
    const marfa = marfaWith(async (request) => {
      const body = (await request.json()) as Record<string, unknown>;
      ids.push(body.id);
      if (!reachable) throw new TypeError('Failed to fetch');
      return created(body, 200);
    });
    await expect(savePage(marfa, PAGE, DRAFT, context(), new Editor())).rejects.toMatchObject({
      problem: { kind: 'unreachable', origin: MARFA },
    });
    reachable = true;
    await savePage(marfa, PAGE, DRAFT, context(), new Editor());
    expect(ids).toEqual([ID, ID]);
  });

  it('asks for Allow in Marfa when the type isn’t granted', async () => {
    const marfa = marfaWith(() =>
      json(
        {
          error: { code: 'type_not_permitted', message: 'No.', details: { type: 'core.bookmark' } },
        },
        403,
      ),
    );
    await expect(savePage(marfa, PAGE, DRAFT, context(), new Editor())).rejects.toMatchObject({
      problem: { kind: 'not-allowed', type: 'core.bookmark' },
    });
  });
});

describe('readSaved', () => {
  it('fills the popup from the item, in any state', async () => {
    const marfa = testMarfa((request) => {
      expect(new URL(request.url).searchParams.get('state')).toBe('any');
      return json({
        item: {
          id: ID,
          type: 'core.media.article',
          version: 5,
          state: 'trashed',
          tier: 'library',
          properties: { notes: 'Mine', body: 'Text' },
          created_at: '2026-12-19T10:00:00Z',
          edges: { 'in-collection': { data: [{ to_id: COLLECTION }], next_cursor: null } },
        },
        metadata: { item_id: ID, tags: ['a'], extensions: {} },
      });
    });
    expect(await readSaved(marfa, ID, settings, typeCatalog(SHIPPED))).toEqual({
      id: ID,
      version: 5,
      type: 'core.media.article',
      state: 'trashed',
      tier: 'library',
      note: 'Mine',
      collection: COLLECTION,
      tags: ['a'],
      articleText: true,
      savedAt: '2026-12-19T10:00:00Z',
    });
  });
});

describe('saveLink and saveImage', () => {
  const from = { address: 'https://example.com/story', title: 'A story' };

  it('saves a link by the Link kind’s mapping', async () => {
    const marfa = testMarfa(async (request) => created((await request.json()) as never));
    await saveLink(
      marfa,
      { address: 'https://other.example/a', text: ' Read this ' },
      from,
      context(),
      ID,
    );
    expect(await marfa.sent[0]?.json()).toEqual({
      id: ID,
      type: 'core.bookmark',
      tier: 'feed',
      properties: {
        url: 'https://other.example/a',
        title: 'Read this',
        source_url: 'https://example.com/story',
        source_title: 'A story',
      },
    });
  });

  it('saves to None when the collection in settings isn’t one this Marfa holds', async () => {
    const link = { ...settings.kinds.link, collection: COLLECTION };
    const stale = { ...context(), settings: { ...settings, kinds: { ...settings.kinds, link } } };
    const marfa = testMarfa(async (request) => created((await request.json()) as never));
    await saveLink(marfa, { address: 'https://other.example/a', text: null }, from, stale, ID);
    expect(await marfa.sent[0]?.json()).not.toHaveProperty('edges');
    await saveLink(
      marfa,
      { address: 'https://other.example/a', text: null },
      from,
      { ...stale, collections: new Set([COLLECTION]) },
      ID,
    );
    expect(await marfa.sent[1]?.json()).toMatchObject({ edges: { 'in-collection': [COLLECTION] } });
  });

  it('stops before sending when a required field has nothing to fill it', async () => {
    const clipping: (typeof SHIPPED)[number] = {
      id: 'acme.clipping',
      label: 'Clipping',
      fields: { url: { type: 'url' }, summary: { type: 'string', required: true } },
      version: 1,
      provenance: { origin: 'registered', plugin: null, created_by: null },
      own_roles: [],
      revision: 'r1',
      creatable: true,
    };
    const link = { ...settings.kinds.link, type: 'acme.clipping' };
    const owned = {
      ...context(),
      settings: { ...settings, kinds: { ...settings.kinds, link } },
      catalog: typeCatalog([...SHIPPED, clipping]),
    };
    const marfa = testMarfa(() => json({}));
    await expect(
      saveLink(marfa, { address: 'https://other.example/a', text: null }, from, owned, ID),
    ).rejects.toMatchObject({ problem: { kind: 'missing-field', field: 'Summary' } });
    expect(marfa.sent).toEqual([]);
  });

  it('uploads the image, then makes its item naming the bytes, titled by its file name', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const marfa = testMarfa(async (request) => {
      if (request.url === `${MARFA}/blobs`) {
        expect(request.headers.get('Content-Type')).toBe('image/png');
        expect(new Uint8Array(await request.arrayBuffer())).toEqual(png);
        return json({ hash: 'sha256:abc', mime_type: 'image/png', size_bytes: 4 }, 201);
      }
      return created((await request.json()) as never);
    });
    const image = {
      fetch: vi.fn(() =>
        Promise.resolve(new Response(png, { headers: { 'Content-Type': 'image/png' } })),
      ),
      inPage: vi.fn(),
      mayReach: vi.fn(() => Promise.resolve(true)),
      hasAccess: vi.fn(),
    };
    await saveImage(
      marfa,
      { address: 'https://images.example/photos/sun%20set.png', alt: null },
      from,
      context(),
      image,
      ID,
    );
    const create = marfa.sent.find((request) => request.url === `${MARFA}/items`);
    expect(await create?.json()).toEqual({
      id: ID,
      type: 'core.file.image',
      tier: 'library',
      properties: {
        url: 'https://images.example/photos/sun%20set.png',
        title: 'sun set.png',
        blob_ref: 'sha256:abc',
        mime_type: 'image/png',
        size_bytes: 4,
        source_url: 'https://example.com/story',
      },
    });
  });

  it('keeps a data: address out of the item, and uploads nothing when the image can’t be got', async () => {
    const marfa = testMarfa(async (request) => {
      if (request.url === `${MARFA}/blobs`) {
        return json({ hash: 'sha256:abc', mime_type: 'image/gif', size_bytes: 6 }, 201);
      }
      return created((await request.json()) as never);
    });
    const image = {
      fetch: vi.fn(),
      inPage: vi.fn(),
      mayReach: vi.fn(() => Promise.resolve(true)),
      hasAccess: vi.fn(),
    };
    await saveImage(
      marfa,
      { address: 'data:image/gif,GIF89a', alt: 'A dot' },
      from,
      context(),
      image,
      ID,
    );
    const body = (await marfa.sent.at(-1)?.json()) as { properties: Record<string, unknown> };
    expect(body.properties.url).toBeUndefined();
    expect(body.properties.title).toBe('A dot');

    const none = testMarfa(() => json({}));
    await expect(
      saveImage(none, { address: 'chrome://favicon/x', alt: null }, from, context(), image, ID),
    ).rejects.toMatchObject({ problem: { kind: 'no-image' } });
    expect(none.sent).toEqual([]);
  });
});

describe('Move to Bin and Undo', () => {
  it('moves the page to the Bin by name, and brings each item back alone', async () => {
    const marfa = testMarfa(async (request) => {
      if (request.url.endsWith('/items/trash-named')) {
        expect(await request.json()).toEqual({ items: [{ id: ID }] });
        return json({ ok: true });
      }
      return created({ id: ID, type: 'core.bookmark', tier: 'library', properties: {} }, 200);
    });
    expect(await binPage(marfa, ID, () => Promise.resolve([]))).toEqual({ ids: [ID] });
    expect(await restoreItems(marfa, [ID])).toMatchObject([{ id: ID, state: 'active' }]);
    expect(marfa.sent.map((request) => request.url.slice(MARFA.length))).toEqual([
      '/items/trash-named',
      `/items/${ID}/restore`,
    ]);
  });
});

/** One item in a Marfa that keeps it, as `POST /items`, `PATCH`, the tag endpoints and `GET` change and read it. */
function keeper(options: { addresses: boolean; stored?: Record<string, unknown> }) {
  let held: Record<string, unknown> & { tags: string[]; version: number } = {
    tags: [],
    version: 0,
    ...options.stored,
  };
  const answer = (status = 200, extra: object = {}) => {
    const { tags, collection, ...item } = held;
    const edges =
      typeof collection === 'string'
        ? { 'in-collection': { data: [{ to_id: collection }], next_cursor: null } }
        : {};
    return json(
      {
        item: { ...item, edges, created_at: '2026-12-20T18:00:00Z' },
        metadata: { item_id: item.id, tags, extensions: {} },
        ...extra,
      },
      status,
    );
  };
  const marfa = testMarfa(async (request) => {
    const path = new URL(request.url).pathname;
    if (path === '/') return json({ features: options.addresses ? ['addresses'] : [] });
    if (path === '/items/addresses') {
      const items =
        held.id === undefined
          ? []
          : [{ id: held.id, type: held.type, title: null, state: held.state, fields: ['url'] }];
      return json({ data: [{ address: 'x', normalized: 'x', items, more: false }] });
    }
    if (request.method === 'GET') return answer();
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (path === '/items') {
      if (held.id === body.id) return answer(200, { acknowledged: true });
      const { edges, tags, ...rest } = body as {
        edges?: Record<string, string[]>;
        tags?: string[];
      };
      held = {
        ...rest,
        state: 'active',
        version: 1,
        tags: tags ?? [],
        collection: edges?.['in-collection']?.[0],
      };
      return answer(201);
    }
    if (path.endsWith('/tags')) {
      held.tags = [...new Set([...held.tags, ...(body.tags as string[])])];
      return json({ tags: held.tags });
    }
    if (request.method === 'DELETE') {
      held.tags = held.tags.filter(
        (tag) => tag !== decodeURIComponent(path.split('/').at(-1) ?? ''),
      );
      return json({ tags: held.tags });
    }
    const { properties, clear_properties, edges, tier } = body as {
      properties?: object;
      clear_properties?: string[];
      edges?: Record<string, string[]>;
      tier?: string;
    };
    const next = Object.fromEntries(
      Object.entries({ ...(held.properties as object), ...properties }).filter(
        ([name]) => !clear_properties?.includes(name),
      ),
    );
    held = { ...held, properties: next, version: held.version + 1 };
    if (tier !== undefined) held.tier = tier;
    if (edges !== undefined) held.collection = edges['in-collection']?.[0];
    return answer();
  });
  return { marfa, held: () => held };
}

describe('Try Again after a lost answer', () => {
  const FIRST = {
    id: ID,
    type: 'core.bookmark',
    state: 'active',
    tier: 'library',
    version: 1,
    properties: { url: 'https://example.com/story', title: 'A story', notes: 'First thought' },
    tags: ['to read'],
  };

  it('finishes this save when the lookup finds the draft’s own item, with the draft as it is now', async () => {
    const { marfa, held } = keeper({ addresses: true, stored: FIRST });
    const afterSaved = vi.fn(() => Promise.resolve());
    const saved = await savePage(marfa, PAGE, DRAFT, { ...context(), afterSaved }, new Editor());
    expect(held()).toMatchObject({
      tier: 'feed',
      collection: COLLECTION,
      tags: ['to read'],
      properties: { notes: 'Read on the train' },
    });
    expect(saved).toEqual({
      existing: false,
      kind: 'page',
      skipped: [],
      page: expect.objectContaining({
        id: ID,
        version: held().version,
        note: 'Read on the train',
        tier: 'feed',
        collection: COLLECTION,
      }) as unknown,
    });
    expect(afterSaved).toHaveBeenCalledOnce();
  });

  it('finishes this save when Marfa acknowledges the create, adding and removing tags', async () => {
    const { marfa, held } = keeper({ addresses: false, stored: { ...FIRST, tags: ['old'] } });
    const saved = await savePage(marfa, PAGE, DRAFT, context(), new Editor());
    expect(held().tags).toEqual(['to read']);
    expect(saved).toMatchObject({ existing: false, page: { tags: ['to read'], tier: 'feed' } });
  });

  it('answers this save’s item as in the Bin when the create is acknowledged with it there', async () => {
    const { marfa } = keeper({ addresses: false, stored: { ...FIRST, state: 'trashed' } });
    const afterSaved = vi.fn(() => Promise.resolve());
    const saved = await savePage(marfa, PAGE, DRAFT, { ...context(), afterSaved }, new Editor());
    expect(saved).toMatchObject({ existing: true, page: { id: ID, state: 'trashed' } });
    expect(afterSaved).not.toHaveBeenCalled();
    expect(marfa.sent.filter((request) => request.method === 'PATCH')).toEqual([]);
  });

  it('never fails a save that succeeded because what follows it failed', async () => {
    const { marfa } = keeper({ addresses: true });
    const afterSaved = vi.fn(() =>
      Promise.reject(new ProblemError({ kind: 'not-saved', code: 'x' })),
    );
    const saved = await savePage(marfa, PAGE, DRAFT, { ...context(), afterSaved }, new Editor());
    expect(saved).toMatchObject({
      existing: false,
      page: { id: ID },
      afterSaveFailed: { kind: 'not-saved', code: 'x' },
    });
  });
});

describe('Save on a page saved elsewhere since the popup looked', () => {
  const OTHER = '019b2f00-0000-7000-8000-0000000000b2';
  const ELSEWHERE = {
    id: OTHER,
    type: 'core.bookmark',
    state: 'active',
    tier: 'library',
    version: 3,
    properties: { url: 'https://example.com/story', title: 'A story', notes: 'From my phone' },
    tags: ['phone'],
  };

  it('adds the draft’s note, tier, collection and tags to it, keeping its own note and tags', async () => {
    const { marfa, held } = keeper({ addresses: true, stored: ELSEWHERE });
    const afterSaved = vi.fn(() => Promise.resolve());
    const saved = await savePage(marfa, PAGE, DRAFT, { ...context(), afterSaved }, new Editor());
    expect(held()).toMatchObject({
      id: OTHER,
      tier: 'feed',
      collection: COLLECTION,
      tags: ['phone', 'to read'],
      properties: { notes: 'From my phone\n\nRead on the train' },
    });
    expect(saved).toMatchObject({
      existing: true,
      added: true,
      page: {
        id: OTHER,
        version: held().version,
        note: 'From my phone\n\nRead on the train',
        tags: ['phone', 'to read'],
      },
    });
    expect(marfa.sent.some((request) => new URL(request.url).pathname === '/items')).toBe(false);
    expect(afterSaved).toHaveBeenCalledOnce();
  });

  it('writes nothing when the draft holds only what it started with', async () => {
    const { marfa } = keeper({
      addresses: true,
      stored: { ...ELSEWHERE, tier: 'feed', collection: COLLECTION },
    });
    const untouched = { ...DRAFT, note: ' ', tier: 'library' as const, collection: null, tags: [] };
    const saved = await savePage(marfa, PAGE, untouched, context(), new Editor());
    expect(saved).toMatchObject({ existing: true, page: { id: OTHER, tier: 'feed' } });
    expect(saved).not.toHaveProperty('added');
    expect(writes(marfa)).toEqual([]);
  });

  it('adds the note once, so sending Save again adds nothing more', async () => {
    const { marfa, held } = keeper({ addresses: true, stored: ELSEWHERE });
    await savePage(marfa, PAGE, DRAFT, context(), new Editor());
    const version = held().version;
    const again = await savePage(marfa, PAGE, DRAFT, context(), new Editor());
    expect(held().version).toBe(version);
    expect(again).not.toHaveProperty('added');
  });
});

describe('Move to Bin in parts, and Undo again', () => {
  const others = Array.from(
    { length: 25 },
    (_, at) => `019b2f00-0000-7000-8000-${String(at).padStart(12, '0')}`,
  );

  it('answers the items that went to the Bin when a later request fails', async () => {
    let requests = 0;
    const marfa = testMarfa(() => {
      requests++;
      return requests === 1
        ? json({ ok: true })
        : json({ error: { code: 'x', message: 'No.' } }, 503);
    });
    const binned = await binPage(marfa, ID, () => Promise.resolve(others));
    expect(binned.ids).toEqual([ID, ...others.slice(0, 19)]);
    expect(binned.notBinned).toEqual({
      ids: others.slice(19),
      problem: { kind: 'unreachable', origin: MARFA },
    });
  });

  it('fails when the request with the page fails, since nothing moved', async () => {
    const marfa = testMarfa(() => json({ error: { code: 'x', message: 'No.' } }, 503));
    await expect(binPage(marfa, ID, () => Promise.resolve(others))).rejects.toMatchObject({
      problem: { kind: 'unreachable' },
    });
  });

  it('counts an item already out of the Bin as restored, and carries on', async () => {
    const [second = ''] = others;
    const marfa = testMarfa((request) => {
      const path = new URL(request.url).pathname;
      if (path === `/items/${ID}/restore`) {
        return json({ error: { code: 'invalid_transition', message: 'Not in the trash.' } }, 400);
      }
      const id = path.includes(second) ? second : ID;
      return created({ id, type: 'core.bookmark', tier: 'library', properties: {} }, 200);
    });
    const restored = await restoreItems(marfa, [ID, second]);
    expect(restored.map((item) => item.id)).toEqual([ID, second]);
    expect(
      marfa.sent.map((request) => `${request.method} ${new URL(request.url).pathname}`),
    ).toEqual([`POST /items/${ID}/restore`, `GET /items/${ID}`, `POST /items/${second}/restore`]);
  });
});
