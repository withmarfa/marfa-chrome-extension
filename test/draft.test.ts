import { describe, expect, it } from 'vitest';
import { MemoryArea } from './fakes';
import { Drafts, newDraft, samePage, type PopupDraft } from '../lib/draft';

const PAGE = 'https://example.com/story?id=4';

const DRAFT: PopupDraft = {
  id: '0193a0b4-0000-7000-8000-000000000001',
  note: 'Read on the train',
  tier: 'feed',
  collection: '0193a0b4-0000-7000-8000-0000000000c1',
  tags: ['trains'],
  articleText: true,
  newCollection: null,
};

describe('the same page', () => {
  it('ignores the fragment, and nothing else', () => {
    expect(samePage(PAGE, `${PAGE}#part-2`)).toBe(true);
    expect(samePage(`${PAGE}#a`, `${PAGE}#b`)).toBe(true);
    expect(samePage(PAGE, 'https://example.com/story?id=5')).toBe(false);
    expect(samePage(PAGE, 'http://example.com/story?id=4')).toBe(false);
  });

  it('is never an address that does not parse', () => {
    expect(samePage('not an address', 'not an address')).toBe(false);
    expect(samePage(PAGE, '')).toBe(false);
  });
});

describe('a new draft', () => {
  it('starts from the page settings and the last Article text choice', () => {
    expect(
      newDraft({
        id: DRAFT.id,
        page: { tier: 'feed', collection: 'c1', tags: ['reading'] },
        articleText: true,
        hasArticle: true,
      }),
    ).toEqual({
      id: DRAFT.id,
      note: '',
      tier: 'feed',
      collection: 'c1',
      tags: ['reading'],
      articleText: true,
      newCollection: null,
    });
  });

  it('leaves Article text off when the page has no article', () => {
    const draft = newDraft({
      id: DRAFT.id,
      page: { tier: 'library', collection: null, tags: [] },
      articleText: true,
      hasArticle: false,
    });
    expect(draft.articleText).toBe(false);
  });

  it('takes Library for a highlight-only tier', () => {
    const draft = newDraft({
      id: DRAFT.id,
      page: { tier: 'page', collection: null, tags: [] },
      articleText: false,
      hasArticle: true,
    });
    expect(draft.tier).toBe('library');
  });
});

describe('drafts per tab', () => {
  it('comes back for the same page, fragment or not', async () => {
    const drafts = new Drafts(new MemoryArea());
    await drafts.keep(7, PAGE, DRAFT);
    expect(await drafts.load(7, `${PAGE}#comments`)).toEqual(DRAFT);
  });

  it('is kept per tab', async () => {
    const drafts = new Drafts(new MemoryArea());
    await drafts.keep(7, PAGE, DRAFT);
    expect(await drafts.load(8, PAGE)).toBeNull();
  });

  it('is not restored on another page, and is dropped', async () => {
    const area = new MemoryArea();
    const drafts = new Drafts(area);
    await drafts.keep(7, PAGE, DRAFT);
    expect(await drafts.load(7, 'https://example.com/other')).toBeNull();
    expect(area.items.size).toBe(0);
  });

  it('is dropped when the tab goes to another address', async () => {
    const area = new MemoryArea();
    const drafts = new Drafts(area);
    await drafts.keep(7, PAGE, DRAFT);
    await drafts.navigated(7, `${PAGE}#top`);
    expect(area.items.size).toBe(1);
    await drafts.navigated(7, 'https://example.com/next');
    expect(area.items.size).toBe(0);
  });

  it('is dropped when the tab closes or the page is saved', async () => {
    const area = new MemoryArea();
    const drafts = new Drafts(area);
    await drafts.keep(7, PAGE, DRAFT);
    await drafts.keep(8, PAGE, DRAFT);
    await drafts.drop(7);
    expect(await drafts.load(7, PAGE)).toBeNull();
    expect(await drafts.load(8, PAGE)).toEqual(DRAFT);
  });

  it('reads nothing from a stored value it does not recognize', async () => {
    const area = new MemoryArea();
    const drafts = new Drafts(area);
    await area.set({ 'draft.7': { address: PAGE, draft: { ...DRAFT, tier: 'shelf' } } });
    expect(await drafts.load(7, PAGE)).toBeNull();
    await area.set({ 'draft.7': 'text' });
    expect(await drafts.load(7, PAGE)).toBeNull();
  });

  it('keeps tags as Marfa takes them', async () => {
    const area = new MemoryArea();
    const drafts = new Drafts(area);
    await area.set({
      'draft.7': { address: PAGE, draft: { ...DRAFT, tags: [' trains ', 'trains', ''] } },
    });
    expect((await drafts.load(7, PAGE))?.tags).toEqual(['trains']);
  });

  it('keeps a collection made in the picker until Save', async () => {
    const drafts = new Drafts(new MemoryArea());
    const made = { ...DRAFT, newCollection: { id: DRAFT.collection ?? '', title: 'Trips 2027' } };
    await drafts.keep(7, PAGE, made);
    expect(await drafts.load(7, PAGE)).toEqual(made);
  });
});
