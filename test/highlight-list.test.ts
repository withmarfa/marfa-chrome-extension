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
    [0, 0, 'Moved to the bin.'],
    [1, 0, 'Moved to the bin, with 1 highlight.'],
    [2, 0, 'Moved to the bin, with 2 highlights.'],
    [2, 1, 'Moved to the bin, with 2 highlights and 1 other item.'],
    [1, 3, 'Moved to the bin, with 1 highlight and 3 other items.'],
    [0, 1, 'Moved to the bin, with 1 other item.'],
    [0, 134, 'Moved to the bin, with 134 other items.'],
  ])('says what went with the page: %i highlights, %i others', (highlights, others, words) => {
    expect(binnedWords({ highlights, others })).toBe(words);
  });
});
