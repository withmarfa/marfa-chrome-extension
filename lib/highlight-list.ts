import type { Highlight, HighlightsTaken } from './highlights';

/** The passage the popup's list shows: the words as the page showed them, or the stored text when it has none. */
export function passageOf(highlight: Pick<Highlight, 'text' | 'anchor'>): string {
  return (highlight.anchor?.exact ?? highlight.text).replace(/\s+/g, ' ').trim();
}

function highlights(count: number): string {
  return `${String(count)} ${count === 1 ? 'highlight' : 'highlights'}`;
}

/** What the popup shows after Move to Bin. */
export function binnedWords(taken: HighlightsTaken): string {
  if (taken === 0) return 'Moved to the bin.';
  return `Moved to the bin, with ${taken === 'unnumbered' ? 'its highlights' : highlights(taken)}.`;
}
