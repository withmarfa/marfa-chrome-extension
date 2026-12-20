// @vitest-environment jsdom
import { Defuddle } from '@defuddle/defuddle';
import { WikipediaExtractor } from '@defuddle/extractors/wikipedia';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MOST_ELEMENTS, readArticle, type LiveMeasures } from '../lib/article';
import { ExtractorRegistry } from '../lib/defuddle-extractors';

const LAZY = `<!doctype html><html><body>
  <figure><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" data-src="/lazy.jpg" alt="Lazy">
  <noscript><img src="/hidden.jpg" alt="Lazy"></noscript></figure>
  <p>Words about the picture, enough of them to be worth reading as the page’s article text.</p>
</body></html>`;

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

function changesTo(page: Document, read: () => void): MutationRecord[] {
  const watch = new MutationObserver(() => undefined);
  watch.observe(page, { subtree: true, childList: true, attributes: true, characterData: true });
  read();
  const changes = watch.takeRecords();
  watch.disconnect();
  return changes;
}

afterEach(() => {
  vi.restoreAllMocks();
});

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

  it('reads a copy, leaving the live page and its document untouched', () => {
    const page = parse(LAZY);
    const createElement = vi.spyOn(page, 'createElement');
    const createRange = vi.spyOn(page, 'createRange');
    const changes = changesTo(page, () => {
      expect(readArticle(page, 'https://example.com/').article).not.toBeNull();
    });
    expect(changes).toEqual([]);
    expect(createElement).not.toHaveBeenCalled();
    expect(createRange).not.toHaveBeenCalled();
  });

  it('reads a copy when Defuddle finds no article and falls back to the whole page', () => {
    const fallback = vi.spyOn(
      Defuddle.prototype as unknown as { _serializeFallbackBody(): string },
      '_serializeFallbackBody',
    );
    vi.spyOn(
      Defuddle.prototype as unknown as { parseInternal(): null },
      'parseInternal',
    ).mockReturnValue(null);
    const page = parse(LAZY);
    const createElement = vi.spyOn(page, 'createElement');
    const cloneBody = vi.spyOn(page.body, 'cloneNode');
    const changes = changesTo(page, () => readArticle(page, 'https://example.com/'));
    expect(fallback).toHaveBeenCalled();
    expect(changes).toEqual([]);
    expect(createElement).not.toHaveBeenCalled();
    expect(cloneBody).not.toHaveBeenCalled();
  });

  it('relies on Defuddle members that exist', () => {
    const members: (keyof LiveMeasures)[] = ['_evaluateMediaQueries', 'flattenShadowRoots'];
    for (const member of members) {
      expect(typeof (Defuddle.prototype as unknown as LiveMeasures)[member]).toBe('function');
    }
  });
});

describe('the extractor registry', () => {
  it('leaves the page to Defuddle when an extractor throws', () => {
    vi.spyOn(WikipediaExtractor.prototype, 'canExtract').mockImplementation(() => {
      throw new Error('broken');
    });
    expect(
      ExtractorRegistry.findExtractor(parse(STORY), 'https://en.wikipedia.org/wiki/A'),
    ).toBeNull();
  });
});
