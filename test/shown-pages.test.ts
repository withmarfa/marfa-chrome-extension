import { describe, expect, it } from 'vitest';
import { ShownPages } from '../lib/shown-pages';
import { MemoryArea } from './fakes';

const TAB = { tabId: 7, url: 'https://example.com/story', document: 'a-document' };

describe('the pages a document showed', () => {
  it('are the newest fifty of the tab, each once, however many are remembered at once', async () => {
    const shown = new ShownPages(new MemoryArea());
    const pages = Array.from({ length: 52 }, (_, n) => `page-${String(n)}`);
    await Promise.all([...pages, 'page-5'].map((page) => shown.add(TAB, page)));
    expect(await shown.of(TAB)).toEqual(
      ['page-5', ...pages.toReversed().filter((page) => page !== 'page-5')].slice(0, 50),
    );
  });

  it('are its own, stay as the tab goes to another document, go with the tab, and hold no address', async () => {
    const area = new MemoryArea();
    const shown = new ShownPages(area);
    const other = { ...TAB, document: 'another-document' };
    await shown.add(TAB, 'page-1');
    await shown.add(other, 'page-2');
    expect(await shown.of(TAB)).toEqual(['page-1']);
    expect(await shown.of(other)).toEqual(['page-2']);
    expect(JSON.stringify([...area.items])).not.toContain('example.com');
    await shown.drop(TAB.tabId);
    expect(area.items.size).toBe(0);
  });
});
