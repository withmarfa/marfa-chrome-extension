import { describe, expect, it } from 'vitest';
import { mergeChanges, noteAfter, ownerSet } from '../lib/merge';
import type { SavedPage } from '../lib/save';

const HELD: SavedPage = {
  id: '019b2f00-0000-7000-8000-0000000000b2',
  version: 3,
  type: 'core.bookmark',
  state: 'active',
  tier: 'library',
  note: 'From my phone',
  collection: 'c1',
  tags: ['phone'],
  articleText: false,
  savedAt: '2026-12-19T10:00:00Z',
};
const DEFAULTS = { tier: 'library' as const, collection: 'c1', tags: ['web'] };

describe('what the owner set in a draft', () => {
  it('leaves out what the draft started with, and a field the owner cleared', () => {
    expect(
      ownerSet({ note: '  ', tier: 'library', collection: null, tags: ['web'] }, DEFAULTS),
    ).toEqual({ note: '', tier: null, collection: null, tags: [] });
  });
});

describe('adding a draft to a page saved elsewhere', () => {
  it('puts the note after the page’s own, adds tags, and sets a chosen tier and collection', () => {
    const set = ownerSet(
      { note: ' Read later ', tier: 'feed', collection: 'c2', tags: ['web', 'phone', 'trains'] },
      DEFAULTS,
    );
    expect(mergeChanges(HELD, set)).toEqual([
      { field: 'note', note: 'From my phone\n\nRead later' },
      { field: 'tier', tier: 'feed' },
      { field: 'collection', collection: 'c2' },
      { field: 'tags', add: ['trains'], remove: [] },
    ]);
  });

  it('writes the note alone to a page with none, and nothing the page holds already', () => {
    const set = ownerSet(
      { note: 'Read later', tier: 'feed', collection: 'c1', tags: [] },
      DEFAULTS,
    );
    expect(mergeChanges({ ...HELD, note: '', tier: 'feed' }, set)).toEqual([
      { field: 'note', note: 'Read later' },
    ]);
    expect(mergeChanges({ ...HELD, note: 'Read later', tier: 'feed' }, set)).toEqual([]);
  });
});

describe('the note shown when the owner typed on while Save ran', () => {
  it('replaces the part Save sent, keeping what came before it', () => {
    expect(noteAfter('Read', 'Read ', 'Read more')).toBe('Read more');
    expect(noteAfter('Mine\n\nRead', 'Read', 'Read more')).toBe('Mine\n\nRead more');
    expect(noteAfter('Mine', '', 'Typed')).toBe('Mine\n\nTyped');
    expect(noteAfter('', '', 'Typed')).toBe('Typed');
  });
});
