import { Defuddle } from '@defuddle/defuddle';
import { createMarkdownContent } from '@defuddle/markdown';
import type { ArticleRead } from './page-values';

/** Defuddle can't be stopped once it starts, so a page with more elements than this is read for metadata only. */
export const MOST_ELEMENTS = 60_000;

function refuse(): Promise<Response> {
  return Promise.reject(new Error('Marfa for Chrome reads only the page.'));
}

/** The page's article as Markdown, through Defuddle's `parse()`, which reads only the page. */
export function readArticle(doc: Document, address: string): ArticleRead {
  if (doc.getElementsByTagName('*').length > MOST_ELEMENTS) {
    return { article: null, reason: 'too-large' };
  }
  try {
    const result = new Defuddle(doc, { url: address, useAsync: false, fetch: refuse }).parse();
    const markdown = createMarkdownContent(result.content, address).trim();
    if (markdown === '' || result.wordCount === 0) return { article: null, reason: 'empty' };
    return { article: { markdown, wordCount: result.wordCount } };
  } catch {
    return { article: null, reason: 'failed' };
  }
}
