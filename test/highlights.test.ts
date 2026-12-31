import { describe, expect, it } from 'vitest';
import { Editor } from '../lib/edit';
import {
  addHighlight,
  binPage,
  deleteHighlight,
  highlightOfPages,
  listHighlights,
  NotThisPageError,
  readHighlightChange,
  readNewHighlight,
  restorePage,
  sameHighlight,
  type NewHighlight,
} from '../lib/highlights';
import { DEFAULT_HIGHLIGHTS, defaultKind, type Settings } from '../lib/settings';
import { KINDS } from '../lib/sources';
import { typeCatalog } from '../lib/types';
import { WrittenText } from '../lib/written';
import { itemStore, json, MemoryArea, testMarfa } from './fakes';
import { SHIPPED } from './fixtures/types';

const PAGE = '019b2f00-0000-7000-8000-00000000aaaa';
const OTHER_PAGE = '019b2f00-0000-7000-8000-00000000bbbb';
const COLLECTION = '019b2f00-0000-7000-8000-00000000c011';

function id(at: number): string {
  return `019b2f00-0000-7000-8000-${String(at).padStart(12, '0')}`;
}

function settingsWith(change: (settings: Settings) => void = () => undefined): Settings {
  const settings: Settings = {
    kinds: Object.fromEntries(KINDS.map((kind) => [kind, defaultKind(kind)])) as Settings['kinds'],
    articleText: false,
    highlights: { ...DEFAULT_HIGHLIGHTS, defaultColor: 'green' },
  };
  change(settings);
  return settings;
}

const catalog = typeCatalog(SHIPPED);

function context(settings = settingsWith(), collections: string[] = []) {
  return { settings, catalog, collections: new Set(collections) };
}

const MADE: NewHighlight = {
  id: id(1),
  quote: {
    exact: 'the soil should dry out',
    prefix: 'Water once a week; ',
    suffix: ' first.  ',
    start: 120,
    end: 143,
  },
  text: '*the soil* should dry out',
  note: '  Check in spring ',
};

function setUp(options?: { pageSize?: number }) {
  const store = itemStore(options);
  const marfa = testMarfa(store.handler);
  store.put({
    id: PAGE,
    type: 'core.bookmark',
    tier: 'feed',
    properties: { url: 'https://a.example/' },
  });
  store.put({ id: OTHER_PAGE, type: 'core.bookmark', properties: { url: 'https://b.example/' } });
  return { store, marfa };
}

function writes(marfa: ReturnType<typeof testMarfa>) {
  return marfa.sent
    .filter((request) => request.method !== 'GET')
    .map((request) => `${request.method} ${new URL(request.url).pathname}`);
}

function highlightOn(
  store: ReturnType<typeof itemStore>,
  page: string,
  at: number,
  start?: number,
) {
  return store.put({
    id: id(at),
    type: 'core.highlight',
    properties: {
      text: `Passage ${String(at)}`,
      exact: `Passage ${String(at)}`,
      color: 'blue',
      ...(start === undefined
        ? {}
        : {
            locator_type: 'offset',
            start_location: String(start),
            end_location: String(start + 9),
          }),
    },
    edges: {
      'excerpt-of': {
        data: [{ type: 'excerpt-of', from_id: id(at), to_id: page }],
        next_cursor: null,
      },
    },
  });
}

describe('making a highlight', () => {
  it('ties it to its page, in the page’s tier, with its anchor exactly as read', async () => {
    const { store, marfa } = setUp();
    const made = await addHighlight(
      marfa,
      { id: PAGE, tier: 'feed' },
      MADE,
      { page_address: 'https://a.example/', page_title: 'Plants', your_note: 'The page’s note' },
      context(),
    );
    const [sent] = marfa.sent.filter((request) => request.method === 'POST');
    expect(await sent?.json()).toEqual({
      id: MADE.id,
      type: 'core.highlight',
      tier: 'feed',
      edges: { 'excerpt-of': [PAGE] },
      properties: {
        text: '*the soil* should dry out',
        note: 'Check in spring',
        color: 'green',
        exact: 'the soil should dry out',
        prefix: 'Water once a week; ',
        suffix: ' first.  ',
        locator_type: 'offset',
        start_location: '120',
        end_location: '143',
      },
    });
    expect(made).toEqual({
      id: MADE.id,
      version: 1,
      text: '*the soil* should dry out',
      note: 'Check in spring',
      color: 'green',
      anchor: {
        exact: 'the soil should dry out',
        prefix: 'Water once a week; ',
        suffix: ' first.  ',
        start: 120,
      },
      createdAt: store.items.get(MADE.id)?.created_at,
    });
  });

  it('keeps the color chosen, the Highlight kind’s collection, and no note when none was written', async () => {
    const { store, marfa } = setUp();
    const settings = settingsWith((each) => {
      each.kinds.highlight = { ...each.kinds.highlight, tier: 'library', collection: COLLECTION };
    });
    await addHighlight(
      marfa,
      { id: PAGE, tier: 'feed' },
      { id: MADE.id, quote: MADE.quote, text: MADE.text, color: 'pink' },
      {},
      context(settings, [COLLECTION]),
    );
    const held = store.items.get(MADE.id);
    expect(held?.tier).toBe('library');
    expect(held?.properties.color).toBe('pink');
    expect(held?.properties).not.toHaveProperty('note');
    expect(Object.keys(held?.edges ?? {}).toSorted()).toEqual(['excerpt-of', 'in-collection']);
  });

  it('makes one highlight however often it is sent', async () => {
    const { store, marfa } = setUp();
    const page = { id: PAGE, tier: 'feed' as const };
    const first = await addHighlight(marfa, page, MADE, {}, context());
    const again = await addHighlight(marfa, page, MADE, {}, context());
    expect(again).toEqual(first);
    expect([...store.items.values()].filter((item) => item.type === 'core.highlight')).toHaveLength(
      1,
    );
  });

  it('refuses an ID that is another page’s highlight, or not a highlight, and changes neither', async () => {
    const { store, marfa } = setUp();
    const theirs = highlightOn(store, OTHER_PAGE, 9);
    const before = structuredClone(theirs);
    const page = { id: PAGE, tier: 'feed' as const };
    await expect(
      addHighlight(marfa, page, { ...MADE, id: theirs.id }, {}, context()),
    ).rejects.toBeInstanceOf(NotThisPageError);
    await expect(
      addHighlight(marfa, page, { ...MADE, id: OTHER_PAGE }, {}, context()),
    ).rejects.toBeInstanceOf(NotThisPageError);
    expect(store.items.get(theirs.id)).toEqual(before);
  });

  it('makes nothing while the Highlight kind is off', async () => {
    const { marfa } = setUp();
    const off = settingsWith((each) => {
      each.kinds.highlight = { ...each.kinds.highlight, enabled: false };
    });
    await expect(
      addHighlight(marfa, { id: PAGE, tier: 'feed' }, MADE, {}, context(off)),
    ).rejects.toMatchObject({ problem: { kind: 'highlights-off' } });
    expect(marfa.sent).toHaveLength(0);
  });
});

describe('listing a page’s highlights', () => {
  it('reads every page of results, leaves out the Bin and other pages, and keeps the page’s order', async () => {
    const { store, marfa } = setUp({ pageSize: 2 });
    highlightOn(store, PAGE, 1, 500);
    highlightOn(store, PAGE, 2);
    highlightOn(store, PAGE, 3, 20);
    highlightOn(store, PAGE, 4, 300);
    highlightOn(store, PAGE, 5, 10).state = 'archived';
    highlightOn(store, PAGE, 6, 5).state = 'trashed';
    highlightOn(store, OTHER_PAGE, 7, 1);
    const listed = await listHighlights(marfa, PAGE, context());
    expect(listed.map((each) => each.id)).toEqual([id(5), id(3), id(4), id(1), id(2)]);
    expect(listed[4]).toMatchObject({ anchor: { exact: 'Passage 2' }, color: 'blue' });
    expect(listed[4]?.anchor).not.toHaveProperty('start');
    const [first] = marfa.sent;
    expect(Object.fromEntries(new URL(first?.url ?? '').searchParams)).toEqual({
      type: 'core.highlight',
      state: 'active,archived',
      filter: `edge[excerpt-of] eq "${PAGE}"`,
      limit: '500',
    });
    expect(marfa.sent).toHaveLength(3);
  });

  it('reads the note from the field the Highlight kind fills with it', async () => {
    const { store, marfa } = setUp();
    highlightOn(store, PAGE, 1).properties.note = 'Look again';
    expect(await listHighlights(marfa, PAGE, context())).toMatchObject([{ note: 'Look again' }]);
    const elsewhere = settingsWith((each) => {
      each.kinds.highlight = { ...each.kinds.highlight, fields: { note: { fixed: 'Kept' } } };
    });
    expect(await listHighlights(marfa, PAGE, context(elsewhere))).toMatchObject([{ note: '' }]);
  });
});

describe('a highlight a page may change', () => {
  it('is a highlight of that page, out of the Bin', async () => {
    const { store, marfa } = setUp();
    const ours = highlightOn(store, PAGE, 1);
    const theirs = highlightOn(store, OTHER_PAGE, 2);
    const binned = highlightOn(store, PAGE, 3);
    binned.state = 'trashed';
    expect(await highlightOfPages(marfa, ours.id, [PAGE])).toEqual({
      version: 1,
      type: 'core.highlight',
    });
    await expect(highlightOfPages(marfa, theirs.id, [PAGE])).rejects.toBeInstanceOf(
      NotThisPageError,
    );
    await expect(highlightOfPages(marfa, PAGE, [PAGE])).rejects.toBeInstanceOf(NotThisPageError);
    await expect(highlightOfPages(marfa, binned.id, [PAGE])).rejects.toMatchObject({
      problem: { kind: 'gone' },
    });
    expect(writes(marfa)).toEqual([]);
  });

  it('changes its color, and its note on the item as it stands after a conflict', async () => {
    const { store, marfa } = setUp();
    const held = highlightOn(store, PAGE, 1);
    const editor = new Editor();
    const editContext = {
      kinds: settingsWith().kinds,
      catalog: () => Promise.resolve(catalog),
      written: new WrittenText(new MemoryArea()),
    };
    const base = { id: held.id, version: 1, type: 'core.highlight' };
    await editor.edit(marfa, { ...base, change: { field: 'color', color: 'purple' } }, editContext);
    held.version = 7;
    const edited = await editor.edit(
      marfa,
      { ...base, version: 2, change: { field: 'note', note: ' Again ' } },
      editContext,
    );
    expect(held.properties).toMatchObject({ color: 'purple', note: 'Again' });
    expect(edited).toEqual({ version: 8, type: 'core.highlight' });
    const patches = marfa.sent.filter((request) => request.method === 'PATCH');
    expect(await Promise.all(patches.map((request) => request.json()))).toEqual([
      { properties: { color: 'purple' }, version: 1, version_match: 'exact' },
      { properties: { note: 'Again' }, version: 2, version_match: 'exact' },
      { properties: { note: 'Again' }, version: 7, version_match: 'exact' },
    ]);
  });

  it('goes to the Bin alone', async () => {
    const { store, marfa } = setUp();
    highlightOn(store, PAGE, 1);
    highlightOn(store, PAGE, 2);
    await deleteHighlight(marfa, id(1));
    expect(store.items.get(id(1))?.state).toBe('trashed');
    expect(store.items.get(id(2))?.state).toBe('active');
    expect(store.items.get(PAGE)?.state).toBe('active');
  });
});

/** What the preview names beneath the page: that many highlights, then that many comments. */
function preview(highlights: number, { others = 0, digest = 'digest', unlisted = 0 } = {}) {
  const takes = [
    ...Array.from({ length: highlights }, () => 'core.highlight'),
    ...Array.from({ length: others }, () => 'core.comment'),
  ];
  const count = takes.length + unlisted + 1;
  return json({
    items: [
      {
        id: PAGE,
        takes: takes.map((type, at) => ({ id: id(at + 1), type })),
        count,
        ...(unlisted > 0 ? { truncated: true } : {}),
      },
    ],
    count,
    digest,
  });
}

function refused(status: number, code: string, details?: object) {
  return json({ error: { code, message: code, details } }, status);
}

/** Each request answered by the next of `answers`. */
function answering(...answers: Response[]) {
  return testMarfa(() => answers.shift() ?? json({ ok: true }));
}

describe('Move to Bin', () => {
  it('trashes the page alone, only as previewed, and counts what Marfa says goes with it', async () => {
    const marfa = answering(preview(2, { others: 1 }));
    expect(await binPage(marfa, PAGE)).toEqual({ highlights: 2, others: 1 });
    expect(writes(marfa)).toEqual(['POST /items/trash-preview', 'POST /items/trash']);
    expect(await marfa.sent[1]?.json()).toEqual({ ids: [PAGE], digest: 'digest' });
  });

  it('counts everything together when Marfa takes more than it names', async () => {
    const marfa = answering(preview(99, { others: 1, unlisted: 34 }));
    expect(await binPage(marfa, PAGE)).toEqual({ highlights: 0, others: 134 });
  });

  it('previews again when what the trash would take has changed', async () => {
    const changed = () => refused(409, 'trash_plan_changed');
    const marfa = answering(preview(1), changed(), preview(2, { digest: 'newer' }));
    expect(await binPage(marfa, PAGE)).toEqual({ highlights: 2, others: 0 });
    expect(await marfa.sent[3]?.json()).toEqual({ ids: [PAGE], digest: 'newer' });

    const twice = answering(preview(1), changed(), preview(2), changed());
    await expect(binPage(twice, PAGE)).rejects.toMatchObject({ code: 'trash_plan_changed' });
    expect(twice.sent).toHaveLength(4);
  });

  it('is done when the page is in the Bin already, as after an answer that was lost', async () => {
    const binned = () => refused(404, 'item_not_found', { trashed: true });
    const before = answering(binned());
    expect(await binPage(before, PAGE)).toEqual({ highlights: 0, others: 0 });
    expect(before.sent).toHaveLength(1);
    expect(await binPage(answering(preview(2), binned()), PAGE)).toEqual({
      highlights: 0,
      others: 0,
    });
  });

  it('fails for a page that is gone', async () => {
    const marfa = answering(refused(404, 'item_not_found'));
    await expect(binPage(marfa, PAGE)).rejects.toMatchObject({ problem: { kind: 'gone' } });
    expect(marfa.sent).toHaveLength(1);
  });
});

describe('Restore', () => {
  const page = (state: string) =>
    json({ item: { id: PAGE, type: 'core.bookmark', version: 1, state, tier: 'library' } });

  it('restores the page alone, in one request', async () => {
    const marfa = answering(page('active'));
    expect(await restorePage(marfa, PAGE)).toMatchObject({ id: PAGE, state: 'active' });
    expect(writes(marfa)).toEqual([`POST /items/${PAGE}/restore`]);
  });

  it('is done when the page is out of the Bin already, as after an answer that was lost', async () => {
    const marfa = answering(refused(400, 'invalid_transition'), page('active'));
    expect(await restorePage(marfa, PAGE)).toMatchObject({ id: PAGE, state: 'active' });
  });

  it('fails on any other refusal', async () => {
    const marfa = answering(refused(404, 'item_not_found'));
    await expect(restorePage(marfa, PAGE)).rejects.toMatchObject({ problem: { kind: 'gone' } });
  });
});

describe('the same highlight again, when the grant can’t read highlights', () => {
  const quote = { exact: 'the soil', start: 0 };

  for (const code of ['type_not_permitted', 'edge_type_not_permitted']) {
    it(`is taken for none on ${code}`, async () => {
      expect(await sameHighlight(answering(refused(403, code)), PAGE, quote)).toBeNull();
    });
  }

  it('still fails on any other refusal', async () => {
    await expect(
      sameHighlight(answering(refused(403, 'forbidden')), PAGE, quote),
    ).rejects.toThrow();
  });
});

describe('what a content script sends', () => {
  const sent = { id: id(1), quote: MADE.quote, text: MADE.text, color: 'blue', note: 'Yes' };

  it('reads a new highlight', () => {
    expect(readNewHighlight(sent)).toEqual(sent);
    expect(readNewHighlight({ ...sent, text: '' })).toMatchObject({ text: MADE.quote.exact });
  });

  it.each([
    ['no ID', { ...sent, id: undefined }],
    ['an ID that is not an item’s', { ...sent, id: 'page' }],
    ['no quote', { ...sent, quote: null }],
    ['an empty quote', { ...sent, quote: { ...MADE.quote, exact: '', end: 120 } }],
    ['positions that don’t fit the quote', { ...sent, quote: { ...MADE.quote, end: 999 } }],
    [
      'a quote too long',
      { ...sent, quote: { ...MADE.quote, exact: 'x'.repeat(100_001), end: 100_121 } },
    ],
    ['a color Marfa has not', { ...sent, color: 'red' }],
    ['a note that is not text', { ...sent, note: 4 }],
    ['nothing at all', null],
  ])('refuses a new highlight with %s', (_, value) => {
    expect(readNewHighlight(value)).toBeNull();
  });

  it('reads a change of color or note, and nothing else', () => {
    expect(readHighlightChange({ field: 'color', color: 'orange' })).toEqual({
      field: 'color',
      color: 'orange',
    });
    expect(readHighlightChange({ field: 'note', note: '' })).toEqual({ field: 'note', note: '' });
    expect(readHighlightChange({ field: 'tier', tier: 'feed' })).toBeNull();
    expect(readHighlightChange({ field: 'color', color: 'red' })).toBeNull();
    expect(readHighlightChange({ field: 'article', on: true })).toBeNull();
  });
});
