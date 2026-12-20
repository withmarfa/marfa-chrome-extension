import { describe, expect, it } from 'vitest';
import { addressesOf, combine, lookUp, typesToFind } from '../lib/lookup';
import { defaultKind } from '../lib/settings';
import { json, lookupMemory, MARFA, testMarfa } from './fakes';
import { SHIPPED } from './fixtures/types';

const TAB = 'https://www.example.com/story?utm_source=feed';
const CANONICAL = 'https://example.com/story';

function item(
  id: string,
  state: 'active' | 'archived' | 'trashed' | 'revoked',
  type = 'core.bookmark',
) {
  return { id, type, title: 'A story', state, fields: ['url'] };
}

function result(address: string, items: ReturnType<typeof item>[]) {
  return { address, normalized: address, items, more: false };
}

describe('addressesOf', () => {
  it('asks for the canonical first, then the tab’s address, each once', () => {
    expect(addressesOf({ address: TAB, canonical: CANONICAL })).toEqual([CANONICAL, TAB]);
    expect(addressesOf({ address: CANONICAL, canonical: CANONICAL })).toEqual([CANONICAL]);
    expect(addressesOf({ address: TAB, canonical: null })).toEqual([TAB]);
  });
});

describe('typesToFind', () => {
  it('asks for the current Page and Article types, then the types used before, each once', () => {
    const kinds = {
      page: { ...defaultKind('page'), type: 'acme.clipping' },
      article: defaultKind('article'),
    };
    expect(typesToFind(kinds, ['core.bookmark', 'acme.clipping', 'acme.old'])).toEqual([
      'acme.clipping',
      'core.media.article',
      'core.bookmark',
      'acme.old',
    ]);
  });

  it('asks for at most ten types, as Marfa takes', () => {
    const used = Array.from({ length: 12 }, (_, at) => `acme.t${String(at)}`);
    expect(
      typesToFind({ page: defaultKind('page'), article: defaultKind('article') }, used),
    ).toHaveLength(10);
  });
});

describe('combine', () => {
  it('is Ready when nothing has the address', () => {
    expect(combine([result(CANONICAL, []), result(TAB, [])])).toEqual({ state: 'ready' });
  });

  it('is Already Saved when an active or archived item has either address', () => {
    expect(combine([result(CANONICAL, []), result(TAB, [item('b', 'archived')])])).toEqual({
      state: 'saved',
      item: item('b', 'archived'),
    });
  });

  it('is In Bin only when every item that has the address is in the Bin', () => {
    expect(combine([result(CANONICAL, [item('a', 'trashed')]), result(TAB, [])])).toEqual({
      state: 'binned',
      item: item('a', 'trashed'),
    });
    expect(
      combine([result(CANONICAL, [item('a', 'trashed')]), result(TAB, [item('c', 'active')])]),
    ).toMatchObject({ state: 'saved', item: { id: 'c' } });
  });

  it('passes over a revoked item', () => {
    expect(combine([result(CANONICAL, [item('a', 'revoked')])])).toEqual({ state: 'ready' });
  });

  it('picks active over archived, then the earlier address, then the oldest item', () => {
    const answer = (results: ReturnType<typeof result>[]) => {
      const found = combine(results);
      return found.state === 'ready' ? null : found.item.id;
    };
    expect(
      answer([result(CANONICAL, [item('01', 'archived')]), result(TAB, [item('02', 'active')])]),
    ).toBe('02');
    expect(
      answer([result(CANONICAL, [item('09', 'active')]), result(TAB, [item('01', 'active')])]),
    ).toBe('09');
    expect(answer([result(CANONICAL, [item('03', 'active'), item('02', 'active')])])).toBe('02');
  });
});

describe('lookUp', () => {
  const kinds = { page: defaultKind('page'), article: defaultKind('article') };
  const page = { address: TAB, canonical: CANONICAL };

  it('asks once, for both addresses, every state, the url and the types', async () => {
    const marfa = testMarfa((request) => {
      if (request.method === 'GET' && new URL(request.url).pathname === '/') {
        return json({ features: ['addresses'] });
      }
      return json({ data: [result(CANONICAL, [item('a', 'active')]), result(TAB, [])] });
    });
    const found = await lookUp(marfa, page, kinds, [], lookupMemory());
    expect(found).toMatchObject({ state: 'saved', item: { id: 'a' } });
    const asked = marfa.sent.filter((request) => request.url === `${MARFA}/items/addresses`);
    expect(asked).toHaveLength(1);
    expect(await asked[0]?.json()).toEqual({
      addresses: [CANONICAL, TAB],
      state: ['active', 'archived', 'trashed'],
      fields: ['url'],
      type: ['core.bookmark', 'core.media.article'],
    });
  });

  it('answers Ready, and says so, when Marfa can’t find by address', async () => {
    const marfa = testMarfa(() => json({ features: [] }));
    expect(await lookUp(marfa, page, kinds, [], lookupMemory())).toEqual({
      state: 'ready',
      unsupported: true,
    });
    expect(marfa.sent.map((request) => new URL(request.url).pathname)).toEqual(['/']);
  });

  it.each([
    [400, 'unknown_type'],
    [403, 'type_not_permitted'],
  ])('asks again with the types Marfa has after %i %s', async (status, code) => {
    const lookups: unknown[] = [];
    const marfa = testMarfa(async (request) => {
      const path = new URL(request.url).pathname;
      if (path === '/') return json({ features: ['addresses'] });
      if (path === '/types') return json({ data: SHIPPED, next_cursor: null });
      const body = (await request.json()) as { type: string[] };
      lookups.push(body.type);
      if (lookups.length === 1) return json({ error: { code, message: 'No.' } }, status);
      return json({ data: [result(CANONICAL, [])] });
    });
    const gone = {
      page: { ...defaultKind('page'), type: 'acme.gone' },
      article: defaultKind('article'),
    };
    expect(await lookUp(marfa, page, gone, ['acme.older'], lookupMemory())).toEqual({
      state: 'ready',
    });
    expect(lookups).toEqual([
      ['acme.gone', 'core.media.article', 'acme.older'],
      ['core.bookmark', 'core.media.article'],
    ]);
  });

  it('leaves out, for the rest of the session, the types this Marfa said it doesn’t have', async () => {
    const asked: string[] = [];
    const marfa = testMarfa(async (request) => {
      const path = new URL(request.url).pathname;
      asked.push(path);
      if (path === '/') return json({ features: ['addresses'] });
      if (path === '/types') return json({ data: SHIPPED, next_cursor: null });
      const body = (await request.json()) as { type: string[] };
      if (body.type.includes('acme.elsewhere')) {
        return json({ error: { code: 'unknown_type', message: 'No.' } }, 400);
      }
      return json({ data: [result(CANONICAL, [])] });
    });
    const memory = lookupMemory();
    await lookUp(marfa, page, kinds, ['acme.elsewhere'], memory);
    asked.length = 0;
    await lookUp(marfa, page, kinds, ['acme.elsewhere'], memory);
    expect(asked).toEqual(['/items/addresses']);
    expect(await memory.unknownTypes.of(MARFA)).toEqual(['acme.elsewhere']);
    expect(await memory.unknownTypes.of('https://other.example')).toEqual([]);
  });

  it('remembers nothing when the type is only not allowed yet', async () => {
    const marfa = testMarfa((request) => {
      const path = new URL(request.url).pathname;
      if (path === '/') return json({ features: ['addresses'] });
      if (path === '/types') return json({ data: SHIPPED, next_cursor: null });
      return json({ error: { code: 'type_not_permitted', message: 'No.' } }, 403);
    });
    const memory = lookupMemory();
    await lookUp(marfa, page, kinds, ['acme.elsewhere'], memory).catch(() => undefined);
    expect(await memory.unknownTypes.of(MARFA)).toEqual([]);
  });
});
