import { describe, expect, it } from 'vitest';
import { binnedView, passageOf } from '../lib/highlight-list';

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
  const PAGE = 'page';
  const ids = (count: number) => Array.from({ length: count }, (_, at) => `h${String(at)}`);

  it('counts the highlights that moved with the page', () => {
    expect(binnedView([], { ids: [PAGE] })).toEqual({
      ids: [PAGE],
      words: 'Moved to the bin.',
      left: null,
    });
    expect(binnedView([], { ids: [PAGE, ...ids(1)] }).words).toBe(
      'Moved to the bin, with 1 highlight.',
    );
  });

  it('counts only what moved when a later batch fails, and offers Try Again for the rest', () => {
    const shown = binnedView([], {
      ids: [PAGE, ...ids(19)],
      notBinned: { ids: ids(25).slice(19), problem: { kind: 'unreachable', origin: 'x' } },
    });
    expect(shown.words).toBe('Moved to the bin, with 19 highlights.');
    expect(shown.left).toEqual({
      kind: 'foot',
      words: '6 highlights weren’t moved to the Bin',
      action: 'try-again',
    });
    const again = binnedView(shown.ids, { ids: ids(25).slice(19) });
    expect(again).toEqual({
      ids: [PAGE, ...ids(25)],
      words: 'Moved to the bin, with 25 highlights.',
      left: null,
    });
  });

  it('says one highlight was left, and offers what the refusal needs', () => {
    const shown = binnedView([], {
      ids: [PAGE, ...ids(19)],
      notBinned: { ids: ['h19'], problem: { kind: 'not-allowed', type: 'core.highlight' } },
    });
    expect(shown.left).toEqual({
      kind: 'foot',
      words: '1 highlight wasn’t moved to the Bin',
      action: 'settings',
    });
  });
});
