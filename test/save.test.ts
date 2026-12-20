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
import { SignedOutError } from '../lib/session';
import { typeCatalog } from '../lib/types';
import { json, MARFA, testMarfa, type Handler } from './fakes';
import { SHIPPED } from './fixtures/types';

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
    features: new Map(),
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
  selection: null,
  article: { article: { markdown: 'Once upon a time.', wordCount: 4 } },
};

const DRAFT: PageDraft = {
  id: ID,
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
    const saved = await savePage(marfa, PAGE, DRAFT, context());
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

  it('saves an Article with its text when Article text is on', async () => {
    const marfa = marfaWith(async (request) => created((await request.json()) as never));
    const saved = await savePage(marfa, PAGE, { ...DRAFT, articleText: true }, context());
    expect(await writes(marfa)[0]?.json()).toMatchObject({
      type: 'core.media.article',
      properties: { body: 'Once upon a time.', word_count: 4 },
    });
    expect(saved).toMatchObject({ kind: 'article', page: { articleText: true } });
  });

  it('saves a Bookmark when Article text is on but the page has no article', async () => {
    const marfa = marfaWith(async (request) => created((await request.json()) as never));
    const plain = { ...PAGE, article: { article: null, reason: 'empty' as const } };
    await savePage(marfa, plain, { ...DRAFT, articleText: true }, context());
    expect(await writes(marfa)[0]?.json()).toMatchObject({ type: 'core.bookmark' });
  });

  it('answers a page saved elsewhere since the popup looked, and saves nothing', async () => {
    const elsewhere = {
      id: 'other',
      type: 'core.bookmark',
      title: null,
      state: 'active',
      fields: ['url'],
    };
    const marfa = marfaWith(
      () =>
        json({
          item: {
            id: 'other',
            type: 'core.bookmark',
            version: 3,
            state: 'active',
            tier: 'library',
            properties: { notes: 'From my phone' },
            created_at: '2026-12-19T10:00:00Z',
            edges: {},
          },
          metadata: { item_id: 'other', tags: ['phone'], extensions: {} },
        }),
      [elsewhere],
    );
    const saved = await savePage(marfa, PAGE, DRAFT, context());
    expect(saved).toMatchObject({
      existing: true,
      page: { id: 'other', note: 'From my phone', tags: ['phone'] },
    });
    expect(writes(marfa)).toEqual([]);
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
    const saved = await savePage(marfa, PAGE, DRAFT, context());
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
    await expect(savePage(marfa, PAGE, DRAFT, context())).rejects.toMatchObject({
      problem: { kind: 'unreachable', origin: MARFA },
    });
    reachable = true;
    await savePage(marfa, PAGE, DRAFT, context());
    expect(ids).toEqual([ID, ID]);
  });

  it('says the sign-in lapsed when Marfa still refuses the token', async () => {
    const marfa = marfaWith(() => json({ error: { code: 'unauthorized', message: 'No.' } }, 401));
    await expect(savePage(marfa, PAGE, DRAFT, context())).rejects.toThrow(SignedOutError);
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
    await expect(savePage(marfa, PAGE, DRAFT, context())).rejects.toMatchObject({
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
      tier: 'library',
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
    const image = { fetch: vi.fn(), inPage: vi.fn(), hasAccess: vi.fn() };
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
    expect(await binPage(marfa, ID)).toEqual({ ids: [ID] });
    expect(await restoreItems(marfa, [ID])).toMatchObject([{ id: ID, state: 'active' }]);
    expect(marfa.sent.map((request) => request.url.slice(MARFA.length))).toEqual([
      '/items/trash-named',
      `/items/${ID}/restore`,
    ]);
  });
});
