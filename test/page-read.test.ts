import { describe, expect, it, vi } from 'vitest';
import {
  ARTICLE_SCRIPT,
  canReadPage,
  METADATA_SCRIPT,
  pageValues,
  readPage,
  type PageScript,
} from '../lib/page-read';
import type { PageMetadata } from '../lib/page-values';

const METADATA: PageMetadata = {
  address: 'https://example.com/story?ref=home',
  canonical: 'https://example.com/story',
  title: 'A story',
  description: null,
  author: 'Ada',
  published: '2026-12-12T00:00:00.000Z',
  image: null,
  language: 'en',
  siteName: 'Example',
  favicon: null,
  selection: null,
};

function scripts(article: () => Promise<unknown>) {
  return vi.fn((_tab: number, file: PageScript) =>
    file === METADATA_SCRIPT ? Promise.resolve(METADATA) : article(),
  );
}

describe('canReadPage', () => {
  it.each([
    ['https://example.com/story', true],
    ['http://localhost:8080/', true],
    ['chrome://settings/', false],
    ['chrome-extension://abcdefghijklmnop/settings.html', false],
    ['view-source:https://example.com/', false],
    ['about:blank', false],
    ['file:///Users/me/notes.html', false],
    ['https://chromewebstore.google.com/detail/abc', false],
    ['https://chrome.google.com/webstore/detail/abc', false],
    ['https://chrome.google.com/search', true],
    ['https://example.com/paper.PDF', false],
    ['not an address', false],
    [undefined, false],
  ])('%s: %s', (address, expected) => {
    expect(canReadPage(address)).toBe(expected);
  });
});

describe('readPage', () => {
  it('reads the metadata, then the article', async () => {
    const article = { article: { markdown: '# A story', wordCount: 2 } };
    const execute = scripts(() => Promise.resolve(article));
    expect(await readPage(7, { execute })).toEqual({
      readable: true,
      page: { ...METADATA, article },
    });
    expect(execute.mock.calls).toEqual([
      [7, METADATA_SCRIPT],
      [7, ARTICLE_SCRIPT],
    ]);
  });

  it('goes on with the metadata alone when the article takes too long', async () => {
    const read = await readPage(7, {
      execute: scripts(() => new Promise(() => undefined)),
      articleMs: 10,
    });
    expect(read).toEqual({
      readable: true,
      page: { ...METADATA, article: { article: null, reason: 'timed-out' } },
    });
  });

  it('goes on with the metadata alone when the article script fails or answers nonsense', async () => {
    for (const article of [() => Promise.reject(new Error('gone')), () => Promise.resolve(42)]) {
      const read = await readPage(7, { execute: scripts(article) });
      expect(read).toMatchObject({
        readable: true,
        page: { article: { article: null, reason: 'failed' } },
      });
    }
  });

  it('can’t read a page Chrome keeps the scripts out of, or that answers nothing', async () => {
    expect(
      await readPage(7, {
        execute: () => Promise.reject(new Error('Cannot access contents of the page')),
      }),
    ).toEqual({ readable: false });
    expect(await readPage(7, { execute: () => Promise.resolve(undefined) })).toEqual({
      readable: false,
    });
  });
});

describe('pageValues', () => {
  it('names the page by its canonical address and leaves out what it lacks', () => {
    expect(
      pageValues(
        { ...METADATA, article: { article: { markdown: '# A story', wordCount: 2 } } },
        '  Later  ',
      ),
    ).toEqual({
      page_address: 'https://example.com/story',
      page_title: 'A story',
      page_author: 'Ada',
      page_date: '2026-12-12T00:00:00.000Z',
      page_language: 'en',
      site_name: 'Example',
      your_note: 'Later',
      article_text: '# A story',
      word_count: 2,
    });
  });

  it('uses the tab’s address when the page names no canonical one', () => {
    const values = pageValues({
      ...METADATA,
      canonical: null,
      article: { article: null, reason: 'empty' },
    });
    expect(values.page_address).toBe('https://example.com/story?ref=home');
    expect(values).not.toHaveProperty('article_text');
    expect(values).not.toHaveProperty('your_note');
  });
});
