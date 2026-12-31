import { describe, expect, it } from 'vitest';
import { changedElsewhere, withAdded, wordsForFailure } from '../lib/highlighter';
import type { Highlight } from '../lib/highlights';
import { AskError } from '../lib/messages';

describe('wordsForFailure', () => {
  it('asks the owner to sign in again once the sign-in lapsed', () => {
    expect(wordsForFailure(new AskError(null, true))).toEqual({
      words: 'Sign in to your Marfa again from the toolbar button.',
      retry: false,
    });
  });

  it('offers Try Again only where trying again can help', () => {
    const retry = (problem: ConstructorParameters<typeof AskError>[0]) =>
      wordsForFailure(new AskError(problem, false)).retry;
    expect(retry({ kind: 'unreachable', origin: 'https://marfa.test' })).toBe(true);
    expect(retry({ kind: 'conflict' })).toBe(true);
    expect(retry({ kind: 'gone' })).toBe(false);
    expect(retry({ kind: 'highlights-off' })).toBe(false);
    expect(retry({ kind: 'not-allowed', type: 'core.highlight' })).toBe(false);
  });

  it('says the highlight is gone when Marfa no longer has it', () => {
    expect(wordsForFailure(new AskError({ kind: 'gone' }, false)).words).toBe(
      'This highlight is no longer in your Marfa.',
    );
  });

  it('falls back to a plain failure for any other refusal', () => {
    expect(wordsForFailure(new AskError(null, false))).toEqual({
      words: 'Your Marfa didn’t save this.',
      retry: true,
    });
  });

  it('claims nothing of the write when no answer came', () => {
    expect(wordsForFailure(new Error('message channel closed'))).toEqual({
      words: 'Your Marfa didn’t answer.',
      retry: true,
    });
  });
});

describe('changedElsewhere', () => {
  it('is false when the answer is the next version after the one the page knew', () => {
    expect(changedElsewhere(3, 4)).toBe(false);
  });

  it('is true when Marfa took another change in between', () => {
    expect(changedElsewhere(3, 6)).toBe(true);
  });
});

describe('withAdded', () => {
  const made = (id: string): Highlight => ({
    id,
    version: 1,
    text: id,
    note: '',
    color: 'yellow',
    anchor: { exact: id, prefix: '', suffix: '', start: 0 },
    createdAt: '2026-12-20T10:00:00.000Z',
  });
  const painted = new Map(['old', 'saving', 'saved', 'listed'].map((id) => [id, made(id)]));
  const added = new Map([
    ['saving', Infinity],
    ['saved', 4],
    ['listed', 4],
  ]);

  it('keeps a highlight still saving, and one Marfa answered after the load was sent', () => {
    const shown = withAdded([made('old'), made('listed')], added, 3, (id) => painted.get(id));
    expect(shown.map(({ id }) => id)).toEqual(['old', 'listed', 'saving', 'saved']);
  });

  it('leaves out one the load was sent after, which Marfa would have listed', () => {
    const shown = withAdded([made('old')], added, 4, (id) => painted.get(id));
    expect(shown.map(({ id }) => id)).toEqual(['old', 'saving']);
  });
});
