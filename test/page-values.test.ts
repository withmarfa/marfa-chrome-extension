// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { acceptCanonical, languageTag, readMetadata, webAddress } from '../lib/page-values';

function page(head: string, body = ''): Document {
  return new DOMParser().parseFromString(
    `<!doctype html><html lang="en-GB"><head>${head}</head><body>${body}</body></html>`,
    'text/html',
  );
}

describe('readMetadata', () => {
  it('reads what a page says about itself', () => {
    const doc = page(`
      <title>Fallback title</title>
      <link rel="canonical" href="/story">
      <link rel="icon" href="/favicon.ico">
      <meta property="og:url" content="https://example.com/story">
      <meta property="og:title" content="A story">
      <meta property="og:description" content="What  happened">
      <meta property="og:image" content="/images/story.jpg">
      <meta property="og:site_name" content="Example">
      <meta name="author" content="Ada Lovelace">
      <meta property="article:published_time" content="2026-12-12T09:30:00+01:00">
    `);
    expect(readMetadata(doc, 'https://example.com/story?ref=home')).toEqual({
      address: 'https://example.com/story?ref=home',
      canonical: 'https://example.com/story',
      title: 'A story',
      description: 'What happened',
      author: 'Ada Lovelace',
      published: '2026-12-12T08:30:00.000Z',
      image: 'https://example.com/images/story.jpg',
      language: 'en-GB',
      siteName: 'Example',
      favicon: 'https://example.com/favicon.ico',
      selection: null,
    });
  });

  it('gives a page with no metadata only its address', () => {
    const doc = new DOMParser().parseFromString('<p>Hello</p>', 'text/html');
    expect(readMetadata(doc, 'https://example.com/')).toEqual({
      address: 'https://example.com/',
      canonical: null,
      title: null,
      description: null,
      author: null,
      published: null,
      image: null,
      language: null,
      siteName: null,
      favicon: null,
      selection: null,
    });
  });

  it('prefers the document’s title to og tags left from the last page of a single-page app', () => {
    const doc = page(`
      <title>Second page</title>
      <meta property="og:url" content="https://app.example/first">
      <meta property="og:title" content="First page">
      <meta property="og:image" content="https://app.example/first.png">
    `);
    const read = readMetadata(doc, 'https://app.example/second');
    expect(read.title).toBe('Second page');
    expect(read.image).toBeNull();
  });

  it('reads the author, date, image and publisher from JSON-LD, ignoring broken JSON-LD', () => {
    const doc = page(`
      <script type="application/ld+json">{ not json</script>
      <script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        '@graph': [
          { '@type': 'WebSite', name: 'Not this' },
          {
            '@type': ['NewsArticle'],
            author: [{ '@type': 'Person', name: 'Ada' }, { name: 'Grace' }],
            datePublished: '12 December 2026',
            image: { url: 'img/lead.png' },
            publisher: { name: 'The Daily' },
          },
        ],
      })}</script>
    `);
    const read = readMetadata(doc, 'https://news.example/a/b');
    expect(read).toMatchObject({
      author: 'Ada, Grace',
      published: '2026-12-12T00:00:00.000Z',
      image: 'https://news.example/a/img/lead.png',
      siteName: 'The Daily',
    });
  });

  it('skips an author given as an address, and a date nobody can read', () => {
    const doc = page(`
      <meta name="author" content="https://example.com/people/ada">
      <meta property="article:published_time" content="last Tuesday">
    `);
    const read = readMetadata(doc, 'https://example.com/story');
    expect(read.author).toBeNull();
    expect(read.published).toBeNull();
  });

  it('reads a date from a time element', () => {
    const doc = page('', '<time datetime="1765531800">Friday</time>');
    expect(readMetadata(doc, 'https://example.com/').published).toBe('2025-12-12T09:30:00.000Z');
  });

  it('resolves addresses against the page’s base', () => {
    const doc = page(
      '<base href="https://static.example/assets/"><meta property="og:image" content="a.png">',
    );
    expect(readMetadata(doc, 'https://example.com/story').image).toBe(
      'https://static.example/assets/a.png',
    );
  });

  it('reads the selection', () => {
    document.body.innerHTML = '<p>Hello there, world</p>';
    const text = document.querySelector('p')?.firstChild;
    if (!text) throw new Error('no text');
    const range = document.createRange();
    range.setStart(text, 0);
    range.setEnd(text, 11);
    document.getSelection()?.addRange(range);
    expect(readMetadata(document, 'https://example.com/').selection).toBe('Hello there');
  });
});

describe('acceptCanonical', () => {
  it.each([
    ['https://example.com/story', 'https://example.com/story?utm=x', 'https://example.com/story'],
    ['https://www.example.com/story', 'https://example.com/story', 'https://www.example.com/story'],
    ['https://elsewhere.example/story', 'https://example.com/story', null],
    ['https://example.com/', 'https://example.com/story', null],
    ['https://example.com/', 'https://example.com/', 'https://example.com/'],
    [null, 'https://example.com/story', null],
  ])('keeps %s on %s as %s', (canonical, address, expected) => {
    expect(acceptCanonical(canonical, address)).toBe(expected);
  });
});

describe('webAddress', () => {
  it.each([
    ['/a.png', 'https://example.com/x/y', 'https://example.com/a.png'],
    ['b.png', 'https://example.com/x/y', 'https://example.com/x/b.png'],
    ['//cdn.example/c.png', 'https://example.com/', 'https://cdn.example/c.png'],
    ['javascript:alert(1)', 'https://example.com/', null],
    ['data:image/png;base64,AAAA', 'https://example.com/', null],
    ['  ', 'https://example.com/', null],
  ])('resolves %s against %s', (value, base, expected) => {
    expect(webAddress(value, base)).toBe(expected);
  });
});

describe('languageTag', () => {
  it.each([
    ['en_GB', 'en-GB'],
    ['fr', 'fr'],
    ['English', null],
    ['', null],
  ])('reads %s as %s', (value, expected) => {
    expect(languageTag(value)).toBe(expected);
  });
});
