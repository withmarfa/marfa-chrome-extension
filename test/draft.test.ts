import { describe, expect, it } from 'vitest';
import { MemoryArea } from './fakes';
import {
  afterSave,
  Drafts,
  highlightAgain,
  knownCollection,
  newDraft,
  opensOn,
  readyDraft,
  samePage,
  toSend,
  type PopupDraft,
} from '../lib/draft';
import { MOST_COLLECTIONS } from '../lib/pickers';
import type { SavedPage } from '../lib/save';

const PAGE = 'https://example.com/story?id=4';

const DRAFT: PopupDraft = {
  id: '0193a0b4-0000-7000-8000-000000000001',
  highlight: '0193a0b4-0000-7000-8000-0000000000ee',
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
      highlight: expect.any(String) as unknown,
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

describe('what Save sends', () => {
  it('sends the draft without the collection made in the picker', () => {
    expect(toSend(DRAFT)).toEqual({
      make: null,
      draft: {
        id: DRAFT.id,
        highlight: DRAFT.highlight,
        note: 'Read on the train',
        tier: 'feed',
        collection: DRAFT.collection,
        tags: ['trains'],
        articleText: true,
      },
    });
  });

  it('makes the new collection first when it is the one chosen', () => {
    const made = { id: 'c-new', title: 'Trips 2027' };
    expect(toSend({ ...DRAFT, collection: 'c-new', newCollection: made }).make).toEqual(made);
    expect(toSend({ ...DRAFT, newCollection: made }).make).toBeNull();
  });
});

describe('the chosen collection', () => {
  const LISTED = [{ id: 'c1', title: 'Trips 2027' }];

  it('stays when Marfa lists it, or when it was made in the picker', () => {
    expect(knownCollection({ ...DRAFT, collection: 'c1' }, LISTED).collection).toBe('c1');
    const made = { ...DRAFT, collection: 'c-new', newCollection: { id: 'c-new', title: 'New' } };
    expect(knownCollection(made, LISTED).collection).toBe('c-new');
  });

  it('is dropped when Marfa no longer has it', () => {
    expect(knownCollection({ ...DRAFT, collection: 'c-gone' }, LISTED).collection).toBeNull();
  });

  it('stays when the list may be cut short', () => {
    const many = Array.from({ length: MOST_COLLECTIONS }, (_, at) => ({
      id: `c${String(at + 10)}`,
      title: null,
    }));
    expect(knownCollection({ ...DRAFT, collection: 'c-far' }, many).collection).toBe('c-far');
  });
});

const SAVED: SavedPage = {
  id: '0193a0b4-0000-7000-8000-0000000000a1',
  version: 1,
  type: 'core.bookmark',
  state: 'active',
  tier: 'feed',
  note: 'Read on the train',
  collection: DRAFT.collection,
  tags: ['trains'],
  articleText: true,
  savedAt: '2026-12-01T10:00:00Z',
};

describe('the draft’s ID', () => {
  it('stays while the page is not saved', () => {
    expect(readyDraft(DRAFT, null)).toBe(DRAFT);
  });

  it('is new once a saved page leaves, after Move to Bin or a delete elsewhere, keeping the form', () => {
    const shown = { ...SAVED, note: 'Edited', tags: ['night'] };
    const next = readyDraft({ ...DRAFT, newCollection: { id: 'c9', title: 'Old' } }, shown);
    expect(next.id).not.toBe(DRAFT.id);
    expect(next.id).not.toBe(SAVED.id);
    expect(next.highlight).not.toBe(DRAFT.highlight);
    expect(next).toEqual({
      id: next.id,
      highlight: next.highlight,
      note: 'Edited',
      tier: 'feed',
      collection: DRAFT.collection,
      tags: ['night'],
      articleText: true,
      newCollection: null,
    });
  });

  it('is new after Save', () => {
    const after = afterSave(
      { existing: false, page: SAVED, kind: 'page', skipped: [] },
      DRAFT,
      DRAFT,
    );
    expect(after.draft.id).not.toBe(DRAFT.id);
    expect(after.draft.newCollection).toBeNull();
  });
});

describe('what Save answers', () => {
  const now = new Date('2026-12-20T09:00:00Z');

  it('reads a save found in the Bin as In the Bin, with a new draft ID', () => {
    const page = { ...SAVED, state: 'trashed' as const };
    const after = afterSave({ existing: true, page }, DRAFT, DRAFT, now);
    expect(after).toMatchObject({ kind: 'in-bin', page });
    expect(after.draft.id).not.toBe(DRAFT.id);
  });

  it('dates a new save now, and a page saved before when it was saved', () => {
    const made = afterSave(
      { existing: false, page: SAVED, kind: 'page', skipped: [] },
      DRAFT,
      DRAFT,
      now,
    );
    const found = afterSave({ existing: true, page: SAVED }, DRAFT, DRAFT, now);
    expect(made).toMatchObject({ kind: 'saved', savedAt: now, changes: [] });
    expect(found).toMatchObject({ kind: 'saved', savedAt: new Date(SAVED.savedAt) });
  });

  it('keeps what the owner changed while saving, and sends it as edits', () => {
    const typed: PopupDraft = {
      ...DRAFT,
      note: 'Read on the train, then again',
      tier: 'library',
      tags: ['night'],
      articleText: false,
    };
    const after = afterSave(
      { existing: false, page: { ...SAVED, collection: 'c2' }, kind: 'page', skipped: [] },
      DRAFT,
      typed,
      now,
    );
    expect(after).toMatchObject({
      kind: 'saved',
      shown: {
        note: 'Read on the train, then again',
        tier: 'library',
        collection: 'c2',
        tags: ['night'],
        articleText: false,
      },
      changes: [
        { field: 'note', note: 'Read on the train, then again' },
        { field: 'tier', tier: 'library' },
        { field: 'tags', add: ['night'], remove: ['trains'] },
        { field: 'article', on: false },
      ],
      make: null,
    });
  });

  it('changes only the tags the owner changed while saving, keeping others the page has', () => {
    const typed: PopupDraft = { ...DRAFT, tags: ['trains', 'night'] };
    const page = { ...SAVED, tags: ['trains', 'elsewhere'] };
    const after = afterSave({ existing: true, page }, DRAFT, typed, now);
    expect(after).toMatchObject({
      shown: { tags: ['trains', 'elsewhere', 'night'] },
      changes: [{ field: 'tags', add: ['night'], remove: [] }],
    });
  });

  it('makes a collection named in the picker while saving before choosing it', () => {
    const made = { id: 'c3', title: 'New while saving' };
    const typed: PopupDraft = { ...DRAFT, collection: 'c3', newCollection: made };
    const after = afterSave(
      { existing: false, page: SAVED, kind: 'page', skipped: [] },
      DRAFT,
      typed,
      now,
    );
    expect(after).toMatchObject({
      kind: 'saved',
      shown: { collection: DRAFT.collection },
      changes: [],
      make: made,
    });
  });

  it('sends a collection chosen while saving that Marfa has', () => {
    const typed: PopupDraft = { ...DRAFT, collection: null };
    const after = afterSave(
      { existing: false, page: SAVED, kind: 'page', skipped: [] },
      DRAFT,
      typed,
      now,
    );
    expect(after).toMatchObject({
      shown: { collection: null },
      changes: [{ field: 'collection', collection: null }],
      make: null,
    });
  });
});

describe('a page saved elsewhere', () => {
  const now = new Date('2026-12-20T09:00:00Z');
  const defaults = { tier: 'library' as const, collection: null, tags: ['web'] };
  const started = newDraft({ id: DRAFT.id, page: defaults, articleText: true, hasArticle: true });

  it('opens on the draft while it holds what the owner set, else on the saved page', () => {
    expect(opensOn(started, defaults)).toBe('saved');
    expect(opensOn({ ...started, articleText: false }, defaults)).toBe('saved');
    expect(opensOn({ ...started, collection: null, tags: [] }, defaults)).toBe('saved');
    expect(opensOn({ ...started, note: 'Read later' }, defaults)).toBe('draft');
    expect(opensOn({ ...started, tags: ['web', 'trains'] }, defaults)).toBe('draft');
    expect(opensOn({ ...started, tier: 'feed' }, defaults)).toBe('draft');
    expect(opensOn({ ...started, collection: 'c1' }, defaults)).toBe('draft');
  });

  it('says Save added the draft to it', () => {
    const page = { ...SAVED, note: 'From my phone\n\nRead on the train' };
    const after = afterSave({ existing: true, page, added: true }, DRAFT, DRAFT, now);
    expect(after).toMatchObject({ kind: 'saved', added: true, changes: [] });
    expect(afterSave({ existing: true, page }, DRAFT, DRAFT, now)).toMatchObject({ added: false });
  });

  it('keeps the page’s own note when the owner typed on while Save added theirs', () => {
    const page = { ...SAVED, note: 'From my phone\n\nRead on the train' };
    const typed = { ...DRAFT, note: 'Read on the train, then again' };
    const after = afterSave({ existing: true, page, added: true }, DRAFT, typed, now);
    const note = 'From my phone\n\nRead on the train, then again';
    expect(after).toMatchObject({ shown: { note }, changes: [{ field: 'note', note }] });
  });
});

describe('saving the highlight again', () => {
  it('sends Save’s own IDs with what the form shows now', () => {
    const shown = {
      note: '  Read twice ',
      tier: 'library' as const,
      collection: null,
      tags: ['trains', 'later'],
      articleText: false,
    };
    const again = highlightAgain(DRAFT, { ...shown, id: 'not this one' } as typeof shown);
    expect(again).toEqual({ ...DRAFT, ...shown, note: 'Read twice' });
    expect(again.tags).not.toBe(shown.tags);
  });
});
