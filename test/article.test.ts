// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { MOST_ELEMENTS, readArticle } from '../lib/article';

const STORY = `<!doctype html><html lang="en"><head><title>A story</title></head><body>
  <nav><a href="/">Home</a> <a href="/news">News</a></nav>
  <article>
    <h1>A story</h1>
    <p>It was a <strong>bright</strong> cold day in April, and the clocks were striking thirteen.
    Winston Smith slipped quickly through the glass doors of Victory Mansions.</p>
    <p>The hallway smelt of boiled cabbage and old rag mats. At one end of it a coloured poster,
    too large for indoor display, had been tacked to the wall.</p>
    <p><a href="/next">Read on</a></p>
  </article>
  <footer>© Example</footer>
</body></html>`;

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

describe('readArticle', () => {
  it('gives the article as Markdown with its word count, without the page’s furniture', () => {
    const read = readArticle(parse(STORY), 'https://example.com/story');
    if (read.article === null) throw new Error(`no article: ${read.reason}`);
    expect(read.article.markdown).toContain('It was a **bright** cold day in April');
    expect(read.article.markdown).toContain('[Read on](https://example.com/next)');
    expect(read.article.markdown).not.toContain('© Example');
    expect(read.article.wordCount).toBeGreaterThan(40);
  });

  it('says a page with nothing to read is empty', () => {
    expect(readArticle(parse('<html><body></body></html>'), 'https://example.com/')).toEqual({
      article: null,
      reason: 'empty',
    });
  });

  it('leaves a huge page to its metadata', () => {
    const doc = parse(`<html><body>${'<span></span>'.repeat(MOST_ELEMENTS)}</body></html>`);
    expect(readArticle(doc, 'https://example.com/')).toEqual({
      article: null,
      reason: 'too-large',
    });
  });
});
