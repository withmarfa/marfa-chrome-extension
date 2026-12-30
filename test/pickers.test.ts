import { describe, expect, it } from 'vitest';
import { findCollections, listCollections, listTags, newCollection } from '../lib/pickers';
import { json, testMarfa } from './fakes';

const READING = { id: 'c1', type: 'core.collection', properties: { title: 'Reading' } };

describe('the pickers', () => {
  it('lists collections by title', async () => {
    const marfa = testMarfa(() =>
      json({ data: [READING, { ...READING, id: 'c2', properties: {} }], next_cursor: null }),
    );
    expect(await listCollections(marfa)).toEqual([
      { id: 'c1', title: 'Reading' },
      { id: 'c2', title: null },
    ]);
    const asked = new URL(marfa.sent[0]?.url ?? '').searchParams;
    expect(Object.fromEntries(asked)).toEqual({
      type: 'core.collection',
      sort: 'properties.title',
      direction: 'asc',
      limit: '500',
    });
  });

  it('finds a collection by searching Marfa', async () => {
    const marfa = testMarfa(() =>
      json({ data: [{ item: READING, metadata: {}, relevance_score: 1 }], next_cursor: null }),
    );
    expect(await findCollections(marfa, ' read ')).toEqual([{ id: 'c1', title: 'Reading' }]);
    const asked = new URL(marfa.sent[0]?.url ?? '');
    expect(asked.pathname).toBe('/search');
    expect(asked.searchParams.get('q')).toBe('read');
    expect(asked.searchParams.get('type')).toBe('core.collection');
  });

  it('makes a collection with the caller’s ID', async () => {
    const marfa = testMarfa(async (request) => {
      const body = (await request.json()) as { id: string; properties: object };
      return json({ item: { ...READING, id: body.id, properties: body.properties } }, 201);
    });
    expect(await newCollection(marfa, ' Reading ', 'c9')).toEqual({ id: 'c9', title: 'Reading' });
    expect(await marfa.sent[0]?.json()).toEqual({
      id: 'c9',
      type: 'core.collection',
      properties: { title: 'Reading' },
    });
  });

  it('lists the owner’s tags, most used first, as Marfa answers them', async () => {
    const tags = [
      { tag: 'work', count: 9 },
      { tag: 'to read', count: 2 },
    ];
    const marfa = testMarfa((request) =>
      new URL(request.url).searchParams.has('cursor')
        ? json({ data: tags.slice(1), next_cursor: null })
        : json({ data: tags.slice(0, 1), next_cursor: 'next' }),
    );
    expect(await listTags(marfa)).toEqual(tags);
  });
});
