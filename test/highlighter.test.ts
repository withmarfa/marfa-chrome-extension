import { describe, expect, it } from 'vitest';
import { changedElsewhere, wordsForFailure } from '../lib/highlighter';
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

  it('falls back to a plain failure for anything else', () => {
    expect(wordsForFailure(new Error('port closed'))).toEqual({
      words: 'Your Marfa didn’t save this.',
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
