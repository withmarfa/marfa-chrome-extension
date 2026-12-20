import { Defuddle } from '@defuddle/defuddle';
import { createMarkdownContent } from '@defuddle/markdown';
import { findSmallImages } from '@defuddle/removals/small-images';
import type { ArticleRead } from './page-values';

/** Defuddle can't be stopped once it starts, so a page with more elements than this is read for metadata only. */
export const MOST_ELEMENTS = 60_000;

/**
 * Defuddle 0.19.13's members for what only the live page can measure. It caches the measurements by selector and
 * image address, so they hold for the copy it reads.
 */
export interface LiveMeasures {
  _evaluateMediaQueries(doc: Document): unknown;
  flattenShadowRoots(original: Document, copy: Document): void;
  _mobileStyles?: unknown;
  _smallImages?: Set<string>;
}

function refuse(): Promise<Response> {
  return Promise.reject(new Error('Marfa for Chrome reads only the page.'));
}

/**
 * The page's article as Markdown, through Defuddle's `parse()`. Defuddle reads a copy of the page, which has no
 * browsing context, because an image it adds or completes in the live page would load with the page's cookies.
 */
export function readArticle(page: Document, address: string): ArticleRead {
  if (page.getElementsByTagName('*').length > MOST_ELEMENTS) {
    return { article: null, reason: 'too-large' };
  }
  try {
    const copy = page.cloneNode(true) as Document;
    const defuddle = new Defuddle(copy, { url: address, useAsync: false, fetch: refuse });
    const live = defuddle as unknown as LiveMeasures;
    live.flattenShadowRoots(page, copy);
    live._mobileStyles = live._evaluateMediaQueries(page);
    live._smallImages = findSmallImages(page, false);
    const result = defuddle.parse();
    const markdown = createMarkdownContent(result.content, address).trim();
    if (markdown === '' || result.wordCount === 0) return { article: null, reason: 'empty' };
    return { article: { markdown, wordCount: result.wordCount } };
  } catch {
    return { article: null, reason: 'failed' };
  }
}
