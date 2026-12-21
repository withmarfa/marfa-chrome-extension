import { describe, expect, it } from 'vitest';
import { Editor, type EditRequest } from '../lib/edit';
import type { PageValues } from '../lib/page-values';
import { ProblemError } from '../lib/problems';
import { defaultKind } from '../lib/settings';
import { KINDS, type Kind } from '../lib/sources';
import { typeCatalog } from '../lib/types';
import { WrittenText } from '../lib/written';
import { json, MARFA, MemoryArea, testMarfa, type Handler } from './fakes';
import { SHIPPED } from './fixtures/types';
import { NO_SELECTION } from '../lib/selection';

const ID = '019b2f00-0000-7000-8000-000000000001';
const kinds = Object.fromEntries(KINDS.map((kind) => [kind, defaultKind(kind)])) as Record<
  Kind,
  ReturnType<typeof defaultKind>
>;
const catalog = () => Promise.resolve(typeCatalog(SHIPPED));
const context = { kinds, catalog, written: new WrittenText(new MemoryArea()) };

const PROPERTIES = { url: 'https://example.com/story', title: 'Mine', notes: 'Old note' };

function stored(version: number, type = 'core.bookmark', properties: object = PROPERTIES) {
  return { id: ID, type, version, state: 'active', tier: 'library', properties };
}

function saved(version: number, type = 'core.bookmark') {
  return json({ item: stored(version, type), metadata: { item_id: ID, tags: [], extensions: {} } });
}

function conflict(version: number, properties: object = PROPERTIES, type = 'core.bookmark') {
  return json(
    {
      error: { code: 'version_conflict', message: 'Changed.' },
      current: { ...stored(version, type, properties), fingerprint: 'f', occurred_at: null },
    },
    409,
  );
}

/** Answers PATCH with each of `answers` in turn, and GET with the item at version 3. */
function marfaWith(answers: (() => Response)[], extra?: Handler) {
  const patches: { version: number; body: Record<string, unknown> }[] = [];
  const marfa = testMarfa(async (request) => {
    if (request.method === 'GET') return json({ item: stored(3), metadata: {} });
    if (request.method === 'PATCH') {
      const body = (await request.json()) as Record<string, unknown> & { version: number };
      patches.push({ version: body.version, body });
      const next = answers.shift();
      if (next === undefined) throw new Error('no answer left');
      return next();
    }
    if (extra) return extra(request);
    throw new Error(`unexpected ${request.method} ${request.url}`);
  });
  return { marfa, patches };
}

const PAGE: PageValues = {
  address: 'https://example.com/story',
  canonical: null,
  title: null,
  description: null,
  author: 'Ada',
  published: null,
  image: null,
  language: null,
  siteName: null,
  favicon: null,
  selection: NO_SELECTION,
  article: { article: { markdown: 'Once upon a time.', wordCount: 4 } },
};

function request(change: EditRequest['change'], version = 3): EditRequest {
  return { id: ID, version, type: 'core.bookmark', change, page: PAGE };
}

describe('editing a saved page', () => {
  it('sends the version read, to match exactly, with only the changed field', async () => {
    const { marfa, patches } = marfaWith([() => saved(4)]);
    const edited = await new Editor().edit(
      marfa,
      request({ field: 'tier', tier: 'feed' }),
      context,
    );
    expect(edited).toEqual({ version: 4, type: 'core.bookmark' });
    expect(patches).toEqual([
      { version: 3, body: { tier: 'feed', version: 3, version_match: 'exact' } },
    ]);
  });

  it('reapplies only the changed field on the item as it stands after a conflict', async () => {
    const { marfa, patches } = marfaWith([() => conflict(7), () => saved(8)]);
    const edited = await new Editor().edit(
      marfa,
      request({ field: 'tier', tier: 'feed' }),
      context,
    );
    expect(edited.version).toBe(8);
    expect(patches.map((patch) => patch.body)).toEqual([
      { tier: 'feed', version: 3, version_match: 'exact' },
      { tier: 'feed', version: 7, version_match: 'exact' },
    ]);
  });

  it('stops with a conflict after a few tries when the item keeps changing', async () => {
    let version = 3;
    const { marfa, patches } = marfaWith(
      Array.from({ length: 9 }, () => () => conflict(++version)),
    );
    const attempt = new Editor().edit(marfa, request({ field: 'tier', tier: 'feed' }), context);
    await expect(attempt).rejects.toThrow(ProblemError);
    await expect(attempt).rejects.toMatchObject({ problem: { kind: 'conflict' } });
    expect(patches).toHaveLength(4);
  });

  it('replaces the collection edge, or removes it for None', async () => {
    const { marfa, patches } = marfaWith([() => saved(3), () => saved(3)]);
    const editor = new Editor();
    const collection = '019b2f00-0000-7000-8000-00000000c011';
    await editor.edit(marfa, request({ field: 'collection', collection }), context);
    await editor.edit(marfa, request({ field: 'collection', collection: null }), context);
    expect(patches.map((patch) => patch.body.edges)).toEqual([
      { 'in-collection': [collection] },
      { 'in-collection': [] },
    ]);
  });

  it('sets the note’s fields, and clears them when the note is emptied', async () => {
    const { marfa, patches } = marfaWith([() => saved(4), () => saved(5)]);
    const editor = new Editor();
    await editor.edit(marfa, request({ field: 'note', note: ' New note ' }), context);
    await editor.edit(marfa, request({ field: 'note', note: '' }, 4), context);
    expect(
      patches.map(({ body: { properties, clear_properties } }) => ({
        properties,
        clear_properties,
      })),
    ).toEqual([
      { properties: { notes: 'New note' }, clear_properties: undefined },
      { properties: {}, clear_properties: ['notes'] },
    ]);
  });

  it('adds and removes tags through the tag endpoints, without a version', async () => {
    const sent: string[] = [];
    const { marfa, patches } = marfaWith([], async (each) => {
      sent.push(`${each.method} ${each.url.slice(MARFA.length)}`);
      if (each.method === 'POST') expect(await each.json()).toEqual({ tags: ['to read'] });
      return json({ tags: ['to read'] });
    });
    const edited = await new Editor().edit(
      marfa,
      request({ field: 'tags', add: ['to read'], remove: ['work/old'] }),
      context,
    );
    expect(sent).toEqual([`POST /items/${ID}/tags`, `DELETE /items/${ID}/tags/work%2Fold`]);
    expect(patches).toEqual([]);
    expect(edited).toEqual({ version: 3, type: 'core.bookmark', tags: ['to read'] });
  });

  it('runs two quick edits one after the other, the second on the version the first made', async () => {
    const { marfa, patches } = marfaWith([() => saved(4), () => saved(5)]);
    const editor = new Editor();
    const both = await Promise.all([
      editor.edit(marfa, request({ field: 'tier', tier: 'feed' }), context),
      editor.edit(marfa, request({ field: 'tier', tier: 'library' }), context),
    ]);
    expect(both.map((edited) => edited.version)).toEqual([4, 5]);
    expect(patches.map((patch) => [patch.body.tier, patch.version])).toEqual([
      ['feed', 3],
      ['library', 4],
    ]);
  });

  it('turns Article text on as a change of type, reading the item first', async () => {
    const { marfa, patches } = marfaWith([() => saved(4, 'core.media.article')]);
    const edited = await new Editor().edit(marfa, request({ field: 'article', on: true }), context);
    expect(edited).toEqual({ version: 4, type: 'core.media.article', removed: {} });
    expect(patches[0]?.body).toEqual({
      type: 'core.media.article',
      retype: true,
      properties: { body: 'Once upon a time.', word_count: 4, author: 'Ada' },
      version: 3,
      version_match: 'exact',
    });
  });

  it('keeps what another device wrote when it turns the text off after a conflict', async () => {
    const article = { ...PROPERTIES, body: 'Once upon a time.', word_count: 1 };
    const written = new WrittenText(new MemoryArea());
    await written.record(ID, { body: 'Once upon a time.' });
    const changed = { ...article, title: 'Renamed elsewhere', author: 'Someone' };
    const marfa = testMarfa(async (each) => {
      if (each.method === 'GET') return json({ item: stored(3, 'core.media.article', article) });
      const body = (await each.json()) as { version: number };
      return body.version === 3 ? conflict(6, changed, 'core.media.article') : saved(7);
    });
    const edited = await new Editor().edit(marfa, request({ field: 'article', on: false }), {
      ...context,
      written,
    });
    expect(edited).toEqual({
      version: 7,
      type: 'core.bookmark',
      removed: { body: 'Once upon a time.', word_count: 1 },
    });
    const last = marfa.sent.at(-1);
    expect(await last?.json()).toEqual({
      type: 'core.bookmark',
      retype: true,
      properties: {},
      clear_properties: ['body', 'word_count'],
      version: 6,
      version_match: 'exact',
    });
  });

  it('builds an edit queued behind a change of type on the new type', async () => {
    const read = typeCatalog([
      ...SHIPPED,
      {
        id: 'acme.read',
        label: 'Read',
        fields: {
          url: { type: 'url' },
          title: { type: 'string' },
          body: { type: 'string' },
          word_count: { type: 'integer' },
          comment: { type: 'string' },
        },
        version: 1,
        provenance: { origin: 'registered', plugin: null, created_by: null },
        own_roles: [],
        revision: 'r1',
        creatable: true,
      },
    ]);
    const owned = {
      written: new WrittenText(new MemoryArea()),
      kinds: {
        ...kinds,
        article: {
          ...kinds.article,
          type: 'acme.read',
          fields: { comment: { from: 'your_note' as const } },
        },
      },
      catalog: () => Promise.resolve(read),
    };
    const { marfa, patches } = marfaWith([
      () => saved(4, 'acme.read'),
      () => saved(5, 'acme.read'),
    ]);
    const editor = new Editor();
    await Promise.all([
      editor.edit(marfa, request({ field: 'article', on: true }), owned),
      editor.edit(marfa, request({ field: 'note', note: 'Mine' }), owned),
    ]);
    expect(patches[1]).toEqual({
      version: 4,
      body: { properties: { comment: 'Mine' }, version: 4, version_match: 'exact' },
    });
  });

  it('writes a note typed just before Move to Bin first', async () => {
    const order: string[] = [];
    const { marfa } = marfaWith([
      () => {
        order.push('note');
        return saved(4);
      },
    ]);
    const editor = new Editor();
    const note = editor.edit(marfa, request({ field: 'note', note: 'Mine' }), context);
    const bin = editor.inTurn(ID, () => {
      order.push('bin');
      return Promise.resolve();
    });
    await Promise.all([note, bin]);
    expect(order).toEqual(['note', 'bin']);
  });
});

/** A Marfa holding one item, which applies each PATCH as Marfa does. */
function holding(properties: Record<string, unknown>, type = 'core.bookmark') {
  let item: ReturnType<typeof stored> & { properties: Record<string, unknown> } = {
    ...stored(3, type),
    properties,
  };
  const marfa = testMarfa(async (each) => {
    if (each.method === 'PATCH') {
      const body = (await each.json()) as {
        type?: string;
        properties?: Record<string, unknown>;
        clear_properties?: string[];
      };
      const cleared = body.clear_properties ?? [];
      const next = Object.fromEntries(
        Object.entries({ ...item.properties, ...body.properties }).filter(
          ([name]) => !cleared.includes(name),
        ),
      );
      item = { ...stored(item.version + 1, body.type ?? item.type), properties: next };
    }
    return json({ item, metadata: { item_id: ID, tags: [], extensions: {} } });
  });
  return { marfa, held: () => item };
}

describe('turning Article text off', () => {
  const NOT_READ: PageValues = { ...PAGE, article: { article: null, reason: 'empty' } };
  const UPDATED: PageValues = {
    ...PAGE,
    article: { article: { markdown: 'An updated story.', wordCount: 3 } },
  };

  async function turnedOn() {
    const { marfa, held } = holding(PROPERTIES);
    const written = new WrittenText(new MemoryArea());
    const editor = new Editor();
    const on = await editor.edit(marfa, request({ field: 'article', on: true }), {
      ...context,
      written,
    });
    const off = (page: PageValues) =>
      editor.edit(
        marfa,
        { ...request({ field: 'article', on: false }, on.version), type: on.type, page },
        { ...context, written },
      );
    return { marfa, held, written, off };
  }

  it.each([
    ['as it reads now', PAGE],
    ['after the story was updated', UPDATED],
    ['when the page can’t be read', NOT_READ],
  ])('clears the text the extension wrote, %s', async (_, page) => {
    const { held, off } = await turnedOn();
    const edited = await off(page);
    expect(held().type).toBe('core.bookmark');
    expect(held().properties).not.toHaveProperty('body');
    expect(edited.removed).toEqual({ body: 'Once upon a time.', word_count: 4 });
  });

  it.each([
    ['an edit', 'Once upon a time, and my thoughts.'],
    ['an edit only to its spacing', 'Once upon a time. '],
  ])('keeps a body the owner changed with %s', async (_, body) => {
    const { marfa, held, off } = await turnedOn();
    await marfa.send((client) =>
      client.PATCH('/items/{id}', {
        params: { path: { id: ID } },
        body: { properties: { body }, version: held().version, version_match: 'exact' },
      }),
    );
    const edited = await off(PAGE);
    expect(held().type).toBe('core.bookmark');
    expect(held().properties.body).toBe(body);
    expect(edited.removed).toEqual({ word_count: 4 });
  });

  it('keeps a body the extension has no record of writing, as on another computer', async () => {
    const article = { ...PROPERTIES, body: 'Once upon a time.', word_count: 4 };
    const { marfa, held } = holding(article, 'core.media.article');
    const edited = await new Editor().edit(
      marfa,
      { ...request({ field: 'article', on: false }), type: 'core.media.article' },
      { ...context, written: new WrittenText(new MemoryArea()) },
    );
    expect(held().type).toBe('core.bookmark');
    expect(held().properties.body).toBe('Once upon a time.');
    expect(edited.removed).toEqual({ word_count: 4 });
  });

  it('records no text that Undo puts back, which may be the owner’s', async () => {
    const { marfa, held } = holding(PROPERTIES);
    const written = new WrittenText(new MemoryArea());
    const restore = { body: 'My own summary.' };
    await new Editor().edit(marfa, request({ field: 'article', on: true, restore }), {
      ...context,
      written,
    });
    expect(held().properties.body).toBe('My own summary.');
    expect(await written.isOwn(ID, restore)).toBe(false);
  });
});
