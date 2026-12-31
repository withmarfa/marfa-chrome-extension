import { describe, expect, it } from 'vitest';
import { binnedWords, passageOf } from '../lib/highlight-list';

describe('a highlight in the popup’s list', () => {
  it('shows the words as the page showed them, on one line', () => {
    const anchor = { exact: 'Each country\n  runs its own tracks.', prefix: '', suffix: '' };
    expect(passageOf({ text: '**Each country** runs its own tracks.', anchor })).toBe(
      'Each country runs its own tracks.',
    );
  });

  it('shows the stored text of a highlight with no quote, such as one made in another app', () => {
    expect(passageOf({ text: ' A night’s sleep. ', anchor: null })).toBe('A night’s sleep.');
  });
});

describe('what Move to Bin shows', () => {
  it.each([
    [0, 'Moved to the bin.'],
    [1, 'Moved to the bin, with 1 highlight.'],
    [24, 'Moved to the bin, with 24 highlights.'],
    ['unnumbered', 'Moved to the bin, with its highlights.'],
  ] as const)('says what went with the page: %s', (highlights, words) => {
    expect(binnedWords(highlights)).toBe(words);
  });
});
