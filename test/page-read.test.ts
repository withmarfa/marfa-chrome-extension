import { describe, expect, it, vi } from 'vitest';
import {
  ARTICLE_SCRIPT,
  canReadPage,
  METADATA_SCRIPT,
  pageValues,
  readPage,
  SELECTION_SCRIPT,
  type PageScript,
} from '../lib/page-read';
import type { PageMetadata } from '../lib/page-values';
import { NO_SELECTION, type Selection } from '../lib/selection';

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
};

const SELECTED: Selection = {
  quote: { exact: 'A passage', prefix: 'Before ', suffix: ' after', start: 7, end: 16 },
  text: '*A passage*',
};

function scripts(article: () => Promise<unknown>, selection: unknown = SELECTED) {
  return vi.fn((_tab: number, file: PageScript) => {
    if (file === METADATA_SCRIPT) return Promise.resolve(METADATA);
    if (file === SELECTION_SCRIPT) return Promise.resolve(selection);
    return article();
  });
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
  it('reads the metadata, then the selection, then the article', async () => {
    const article = { article: { markdown: '# A story', wordCount: 2 } };
    const execute = scripts(() => Promise.resolve(article));
    expect(await readPage(7, { execute })).toEqual({
      readable: true,
      page: { ...METADATA, selection: SELECTED, article },
    });
    expect(execute.mock.calls).toEqual([
      [7, METADATA_SCRIPT],
      [7, SELECTION_SCRIPT],
      [7, ARTICLE_SCRIPT],
    ]);
  });

  it('can leave the article unread', async () => {
    const execute = scripts(() => Promise.reject(new Error('Not asked for.')));
    expect(await readPage(7, { execute, article: false })).toEqual({
      readable: true,
      page: { ...METADATA, selection: SELECTED, article: { article: null, reason: 'not-read' } },
    });
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it('reads no selection from an answer it doesn’t know, and keeps the reason it knows', async () => {
    const read = async (selection: unknown) => {
      const page = await readPage(7, {
        execute: scripts(() => Promise.resolve(null), selection),
        article: false,
      });
      return page.readable ? page.page.selection : null;
    };
    expect(await read({ quote: null, reason: 'field' })).toEqual({ quote: null, reason: 'field' });
    expect(await read({ quote: null, reason: 'anything' })).toEqual(NO_SELECTION);
    expect(await read({ ...SELECTED, quote: { ...SELECTED.quote, end: 99 } })).toEqual(
      NO_SELECTION,
    );
    expect(await read({ ...SELECTED, quote: { ...SELECTED.quote, start: -1 } })).toEqual(
      NO_SELECTION,
    );
    expect(await read({ ...SELECTED, text: '' })).toEqual({ ...SELECTED, text: 'A passage' });
  });

  it('goes on with the metadata alone when the article takes too long', async () => {
    const read = await readPage(7, {
      execute: scripts(() => new Promise(() => undefined)),
      articleMs: 10,
    });
    expect(read).toEqual({
      readable: true,
      page: { ...METADATA, selection: SELECTED, article: { article: null, reason: 'timed-out' } },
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
        {
          ...METADATA,
          selection: SELECTED,
          article: { article: { markdown: '# A story', wordCount: 2 } },
        },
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
      selection: NO_SELECTION,
      article: { article: null, reason: 'empty' },
    });
    expect(values.page_address).toBe('https://example.com/story?ref=home');
    expect(values).not.toHaveProperty('article_text');
    expect(values).not.toHaveProperty('your_note');
  });
});
