import { describe, expect, it } from 'vitest';
import { Editor, type EditRequest } from '../lib/edit';
import type { PageValues } from '../lib/page-values';
import { ProblemError } from '../lib/problems';
import { defaultKind } from '../lib/settings';
import { KINDS, type Kind } from '../lib/sources';
import { typeCatalog } from '../lib/types';
import { json, MARFA, testMarfa, type Handler } from './fakes';
import { SHIPPED } from './fixtures/types';

const ID = '019b2f00-0000-7000-8000-000000000001';
const kinds = Object.fromEntries(KINDS.map((kind) => [kind, defaultKind(kind)])) as Record<
  Kind,
  ReturnType<typeof defaultKind>
>;
const context = { kinds, catalog: () => Promise.resolve(typeCatalog(SHIPPED)) };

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
  selection: null,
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
    const changed = { ...article, title: 'Renamed elsewhere', author: 'Someone' };
    const marfa = testMarfa(async (each) => {
      if (each.method === 'GET') return json({ item: stored(3, 'core.media.article', article) });
      const body = (await each.json()) as { version: number };
      return body.version === 3 ? conflict(6, changed, 'core.media.article') : saved(7);
    });
    const edited = await new Editor().edit(
      marfa,
      request({ field: 'article', on: false }),
      context,
    );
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
