import type { Highlight, Taken } from './highlights';

/** The passage the popup's list shows: the words as the page showed them, or the stored text when it has none. */
export function passageOf(highlight: Pick<Highlight, 'text' | 'anchor'>): string {
  return (highlight.anchor?.exact ?? highlight.text).replace(/\s+/g, ' ').trim();
}

function counted(count: number, noun: string): string[] {
  return count === 0 ? [] : [`${String(count)} ${noun}${count === 1 ? '' : 's'}`];
}

/** What the popup shows after Move to Bin. */
export function binnedWords({ highlights, others }: Taken): string {
  const went = [...counted(highlights, 'highlight'), ...counted(others, 'other item')];
  return went.length === 0 ? 'Moved to the bin.' : `Moved to the bin, with ${went.join(' and ')}.`;
}
