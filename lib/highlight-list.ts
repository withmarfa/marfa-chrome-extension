import type { Highlight } from './highlights';
import { AskError } from './messages';
import { readRefusal, type Foot } from './refusal';
import type { Binned } from './save';

/** The passage the popup's list shows: the words as the page showed them, or the stored text when it has none. */
export function passageOf(highlight: Pick<Highlight, 'text' | 'anchor'>): string {
  return (highlight.anchor?.exact ?? highlight.text).replace(/\s+/g, ' ').trim();
}

function highlights(count: number): string {
  return `${String(count)} ${count === 1 ? 'highlight' : 'highlights'}`;
}

/**
 * What the popup shows after Move to Bin, or after its Try Again moved the rest: every item moved so far, for Undo,
 * the words for the page and the highlights that moved with it, and a foot when some are still out of the Bin.
 */
export function binnedView(
  before: string[],
  binned: Binned,
): { ids: string[]; words: string; left: Foot | null } {
  const ids = [...before, ...binned.ids];
  const moved = ids.length - 1;
  const words = moved === 0 ? 'Moved to the bin.' : `Moved to the bin, with ${highlights(moved)}.`;
  const rest = binned.notBinned;
  if (rest === undefined || rest.ids.length === 0) return { ids, words, left: null };
  const refusal = readRefusal(new AskError(rest.problem, false));
  const count = rest.ids.length;
  return {
    ids,
    words,
    left: {
      kind: 'foot',
      words: `${highlights(count)} ${count === 1 ? 'wasn’t' : 'weren’t'} moved to the Bin`,
      action: refusal.kind === 'foot' ? refusal.action : 'try-again',
    },
  };
}
