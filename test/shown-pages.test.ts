import { describe, expect, it } from 'vitest';
import { ShownPages } from '../lib/shown-pages';
import { MemoryArea } from './fakes';

const TAB = { tabId: 7, url: 'https://example.com/story', document: 'a-document' };

describe('the pages a document showed', () => {
  it('are the newest ten, each once, however many are remembered at once', async () => {
    const shown = new ShownPages(new MemoryArea());
    const pages = Array.from({ length: 12 }, (_, n) => `page-${String(n)}`);
    await Promise.all([...pages, 'page-5'].map((page) => shown.add(TAB, page)));
    expect(await shown.of(TAB)).toEqual(
      ['page-5', ...pages.toReversed().filter((page) => page !== 'page-5')].slice(0, 10),
    );
  });

  it('go when another document shows a page in the tab, or the tab goes, and never hold an address', async () => {
    const area = new MemoryArea();
    const shown = new ShownPages(area);
    await shown.add(TAB, 'page-1');
    expect(JSON.stringify([...area.items])).not.toContain('example.com');
    const next = { ...TAB, document: 'another-document' };
    await shown.add(next, 'page-2');
    expect(await shown.of(TAB)).toEqual([]);
    // The document before may be dropped only once the next one has shown its page.
    await shown.drop(TAB.tabId, TAB.document);
    expect(await shown.of(next)).toEqual(['page-2']);
    await shown.drop(TAB.tabId);
    expect(area.items.size).toBe(0);
  });
});
