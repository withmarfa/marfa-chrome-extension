import { describe, expect, it } from 'vitest';
import { suggestTags, tagChange, withTags } from '../lib/tags';

const OWNED = [
  { tag: 'travel', count: 40 },
  { tag: 'sleeper', count: 12 },
  { tag: 'slow-travel', count: 30 },
  { tag: 'trains', count: 25 },
  { tag: 'Islands', count: 3 },
];

describe('tag suggestions', () => {
  it('puts tags that start with what was typed first, most used first', () => {
    expect(suggestTags(OWNED, 'sl', [])).toEqual(['slow-travel', 'sleeper', 'Islands']);
  });

  it('matches any case and leaves out the chosen tags', () => {
    expect(suggestTags(OWNED, 'TRA', ['trains'])).toEqual(['travel', 'slow-travel']);
  });

  it('suggests nothing until something is typed', () => {
    expect(suggestTags(OWNED, '  ', [])).toEqual([]);
  });

  it('suggests at most six', () => {
    const many = Array.from({ length: 10 }, (_, at) => ({ tag: `tag${String(at)}`, count: at }));
    expect(suggestTags(many, 'tag', [])).toHaveLength(6);
  });
});

describe('adding tags', () => {
  it('adds what was typed, split at commas, as Marfa takes tags', () => {
    expect(withTags(['trains'], ' night , trains,,sleeper ')).toEqual([
      'trains',
      'night',
      'sleeper',
    ]);
  });

  it('says what changed, for a saved page', () => {
    expect(tagChange(['trains', 'old'], ['trains', 'night'])).toEqual({
      add: ['night'],
      remove: ['old'],
    });
  });
});
