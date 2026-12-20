import type { Highlight } from './highlights';

/** The passage the popup's list shows: the words as the page showed them, or the stored text when it has none. */
export function passageOf(highlight: Pick<Highlight, 'text' | 'anchor'>): string {
  return (highlight.anchor?.exact ?? highlight.text).replace(/\s+/g, ' ').trim();
}
