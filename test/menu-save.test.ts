import { describe, expect, it, vi } from 'vitest';
import { MemoryArea } from './fakes';
import { Drafts, type PopupDraft } from '../lib/draft';
import type { MenuClick } from '../lib/menu';
import {
  linkText,
  menuDraft,
  onHighlightCommand,
  onMenuClick,
  pillFor,
  saveFromMenu,
  type MenuSaveDeps,
  type MenuClickDeps,
} from '../lib/menu-save';
import type { PageRead } from '../lib/page-read';
import type { PageValues } from '../lib/page-values';
import { ProblemError } from '../lib/problems';
import { NO_SELECTION } from '../lib/selection';
import type { PageSaved, SavedPage } from '../lib/save';
import { SignedOutError } from '../lib/session';
import { DEFAULT_HIGHLIGHTS, defaultKind, type Settings } from '../lib/settings';
import { KINDS } from '../lib/sources';

const ADDRESS = 'https://example.com/story';
const ID = '0193a0b4-0000-7000-8000-0000000000aa';
const STORED_ID = '0193a0b4-0000-7000-8000-0000000000bb';

const SETTINGS: Settings = {
  kinds: Object.fromEntries(KINDS.map((kind) => [kind, defaultKind(kind)])) as Settings['kinds'],
  articleText: true,
  highlights: DEFAULT_HIGHLIGHTS,
};
SETTINGS.kinds.page = { ...SETTINGS.kinds.page, tier: 'feed', tags: ['reading'] };

const PAGE: PageValues = {
  address: ADDRESS,
  canonical: null,
  title: 'The story',
  description: null,
  author: null,
  published: null,
  image: null,
  language: null,
  siteName: null,
  favicon: null,
  selection: {
    quote: { exact: 'A sentence', prefix: '', suffix: ' the owner', start: 0, end: 10 },
    text: 'A sentence',
  },
  article: { article: { markdown: 'The text.', wordCount: 2 } },
};

const SAVED: SavedPage = {
  id: ID,
  version: 1,
  type: 'core.media.article',
  state: 'active',
  tier: 'feed',
  note: '',
  collection: null,
  tags: ['reading'],
  articleText: true,
  savedAt: '2026-12-20T12:00:00Z',
};

const STORED: PopupDraft = {
  id: STORED_ID,
  highlight: '0193a0b4-0000-7000-8000-0000000000ee',
  note: 'Read on the train',
  tier: 'library',
  collection: null,
  tags: ['trains'],
  articleText: true,
  newCollection: null,
};

const CLICK_PAGE: MenuClick = { kind: 'page', tabId: 7, frameId: 0, address: `${ADDRESS}#top` };

function deps(
  read: PageRead = { readable: true, page: PAGE },
  saved: PageSaved = { existing: false, page: SAVED, kind: 'article', skipped: [] },
) {
  const area = new MemoryArea();
  const answer = vi.fn((request: { kind: string }): Promise<unknown> =>
    Promise.resolve(request.kind === 'save-page' ? saved : { id: ID }),
  );
  return {
    area,
    drafts: new Drafts(area),
    readPage: vi.fn<MenuSaveDeps['readPage']>(() => Promise.resolve(read)),
    settings: () => Promise.resolve(SETTINGS),
    newId: () => ID,
    answer: answer as unknown as MenuSaveDeps['answer'] & typeof answer,
  };
}

describe('the draft Save Page uses', () => {
  it('is the tab’s popup draft, so the menu and the popup never make two items', () => {
    expect(menuDraft(STORED, { id: ID, settings: SETTINGS })).toEqual(STORED);
  });

  it('is a new draft from the page settings when the popup kept none', () => {
    expect(menuDraft(null, { id: ID, settings: SETTINGS })).toEqual({
      id: ID,
      highlight: expect.any(String) as unknown,
      note: '',
      tier: 'feed',
      collection: null,
      tags: ['reading'],
      articleText: true,
      newCollection: null,
    });
  });
});

describe('Save Page from the menu', () => {
  it('saves with the popup’s draft ID and fields, then drops the draft', async () => {
    const d = deps();
    await d.drafts.keep(7, ADDRESS, STORED);
    expect(await saveFromMenu(CLICK_PAGE, null, d)).toBe('saved');
    expect(d.answer).toHaveBeenCalledWith({
      kind: 'save-page',
      tabId: 7,
      page: { ...PAGE, selection: NO_SELECTION },
      draft: {
        id: STORED_ID,
        highlight: STORED.highlight,
        note: 'Read on the train',
        tier: 'library',
        collection: null,
        tags: ['trains'],
        articleText: true,
      },
    });
    expect(await d.drafts.load(7, ADDRESS)).toBeNull();
  });

  it('keeps its new draft for the tab while it saves, so a popup opened meanwhile uses the same ID', async () => {
    const d = deps();
    let during: PopupDraft | null = null;
    d.answer.mockImplementation(async () => {
      during = await d.drafts.load(7, ADDRESS);
      return { existing: false, page: SAVED, kind: 'article', skipped: [] };
    });
    await saveFromMenu(CLICK_PAGE, null, d);
    expect(during).toMatchObject({ id: ID, tier: 'feed' });
  });

  it('keeps its draft before it reads the page, so a popup opened while it reads uses the same ID', async () => {
    const d = deps();
    let reading: PopupDraft | null = null;
    d.readPage.mockImplementation(async () => {
      reading = await d.drafts.load(7, ADDRESS);
      return { readable: true, page: PAGE };
    });
    await saveFromMenu(CLICK_PAGE, null, d);
    expect(reading).toMatchObject({ id: ID, tier: 'feed', articleText: true });
  });

  it('keeps the popup’s Article text choice when the page has no article, but sends it off', async () => {
    const d = deps({
      readable: true,
      page: { ...PAGE, article: { article: null, reason: 'empty' } },
    });
    let kept: PopupDraft | null = null;
    d.answer.mockImplementation(async () => {
      kept = await d.drafts.load(7, ADDRESS);
      return { existing: false, page: SAVED, kind: 'page', skipped: [] };
    });
    await saveFromMenu(CLICK_PAGE, null, d);
    expect(kept).toMatchObject({ articleText: true });
    expect(d.answer.mock.calls.at(-1)?.[0]).toMatchObject({ draft: { articleText: false } });
  });

  it('keeps the draft when the save fails, so trying again can’t save the page twice', async () => {
    const d = deps();
    d.answer.mockRejectedValue(new ProblemError({ kind: 'unreachable', origin: ADDRESS }));
    await expect(saveFromMenu(CLICK_PAGE, null, d)).rejects.toThrow('unreachable');
    expect((await d.drafts.load(7, ADDRESS))?.id).toBe(ID);
  });

  it('makes a collection the popup named but has not made yet, before saving into it', async () => {
    const d = deps();
    const made = { id: '0193a0b4-0000-7000-8000-0000000000c1', title: 'Trains' };
    await d.drafts.keep(7, ADDRESS, { ...STORED, collection: made.id, newCollection: made });
    await saveFromMenu(CLICK_PAGE, null, d);
    expect(d.answer.mock.calls.map(([request]) => request.kind)).toEqual([
      'new-collection',
      'save-page',
    ]);
    expect(d.answer).toHaveBeenNthCalledWith(1, {
      kind: 'new-collection',
      title: 'Trains',
      id: made.id,
    });
  });

  it('says so when the page’s own item is in the Bin', async () => {
    const d = deps(undefined, { existing: true, page: { ...SAVED, state: 'trashed' } });
    expect(await saveFromMenu(CLICK_PAGE, null, d)).toBe('in-bin');
  });

  it('answers a page saved elsewhere as saved', async () => {
    const d = deps(undefined, { existing: true, page: SAVED });
    expect(await saveFromMenu(CLICK_PAGE, null, d)).toBe('saved');
  });

  it('saves nothing from a page it can’t read', async () => {
    const d = deps({ readable: false });
    expect(await saveFromMenu(CLICK_PAGE, null, d)).toBe('unreadable');
    expect(d.answer).not.toHaveBeenCalled();
  });
});

describe('Highlight from the menu and ⌃⇧H', () => {
  const CLICK: MenuClick = { kind: 'highlight', tabId: 7, frameId: 0, address: ADDRESS };
  const HIGHLIGHT_ID = '0193a0b4-0000-7000-8000-0000000000dd';
  const QUICK: PageValues = { ...PAGE, article: { article: null, reason: 'not-read' } };

  function highlighting(
    found: 'saved' | 'ready' | 'binned',
    saved: PageSaved = { existing: found === 'saved', page: SAVED, kind: 'article', skipped: [] },
    quick: PageValues = QUICK,
  ) {
    const d = deps({ readable: true, page: quick }, saved);
    d.readPage.mockImplementation((_tabId: number, parts?: { article?: false }) =>
      Promise.resolve({ readable: true, page: parts?.article === false ? quick : PAGE }),
    );
    d.answer.mockImplementation((request: { kind: string }) =>
      Promise.resolve(
        request.kind === 'lookup'
          ? found === 'ready'
            ? { state: 'ready' }
            : { state: found, page: SAVED }
          : saved,
      ),
    );
    const ids = [HIGHLIGHT_ID, ID];
    return { ...d, newId: () => ids.shift() ?? ID };
  }

  const sent = (d: ReturnType<typeof highlighting>) =>
    d.answer.mock.calls.map(([request]) => request).find((request) => request.kind === 'save-page');

  it('adds the selection to a page already saved, from one read without the article', async () => {
    const d = highlighting('saved');
    expect(await saveFromMenu(CLICK, null, d)).toBe('saved');
    expect(d.readPage.mock.calls).toEqual([[7, { article: false }]]);
    expect(d.answer).toHaveBeenCalledWith({ kind: 'lookup', tabId: 7, page: QUICK });
    expect(sent(d)).toMatchObject({
      page: { selection: PAGE.selection },
      draft: { id: ID, highlight: HIGHLIGHT_ID },
    });
  });

  it('saves a page not saved yet in full, with the selection it read first', async () => {
    const moved = { ...PAGE, selection: NO_SELECTION };
    const d = highlighting('ready', undefined, QUICK);
    d.readPage.mockImplementation((_tabId: number, parts?: { article?: false }) =>
      Promise.resolve({ readable: true, page: parts?.article === false ? QUICK : moved }),
    );
    await d.drafts.keep(7, ADDRESS, STORED);
    expect(await saveFromMenu(CLICK, null, d)).toBe('saved');
    expect(d.readPage.mock.calls).toEqual([[7, { article: false }], [7]]);
    expect(sent(d)).toMatchObject({
      page: { article: PAGE.article, selection: PAGE.selection },
      draft: { id: STORED_ID, highlight: HIGHLIGHT_ID, note: 'Read on the train' },
    });
    expect(await d.drafts.load(7, ADDRESS)).toBeNull();
  });

  it('saves a page that is only in the Bin as a new one, as Save Page does', async () => {
    const d = highlighting('binned');
    await saveFromMenu(CLICK, null, d);
    expect(d.readPage).toHaveBeenCalledTimes(2);
  });

  it.each(['none', 'blank', 'field', 'editable', 'frame', 'too-long'] as const)(
    'writes nothing for a selection it can’t highlight: %s',
    async (reason) => {
      const d = highlighting('saved', undefined, { ...QUICK, selection: { quote: null, reason } });
      expect(await saveFromMenu(CLICK, null, d)).toEqual({ unselected: reason });
      expect(d.answer).not.toHaveBeenCalled();
    },
  );

  it('reads nothing when the menu was opened in a frame, whose selection is the frame’s own', async () => {
    const d = highlighting('saved');
    expect(await saveFromMenu({ ...CLICK, frameId: 3 }, null, d)).toEqual({ unselected: 'frame' });
    expect(d.readPage).not.toHaveBeenCalled();
    expect(d.answer).not.toHaveBeenCalled();
  });

  it('writes nothing on a page it can’t read, such as Chrome’s own, the Web Store or a PDF', async () => {
    const d = highlighting('saved');
    d.readPage.mockResolvedValue({ readable: false });
    expect(await saveFromMenu(CLICK, null, d)).toBe('unreadable');
    expect(d.answer).not.toHaveBeenCalled();
  });

  it('reads nothing while the Highlight kind is off', async () => {
    const d = highlighting('saved');
    const off = structuredClone(SETTINGS);
    off.kinds.highlight.enabled = false;
    await expect(
      saveFromMenu(CLICK, null, { ...d, settings: () => Promise.resolve(off) }),
    ).rejects.toThrow('highlights-off');
    expect(d.readPage).not.toHaveBeenCalled();
  });

  it('says the page is saved when its highlight isn’t', async () => {
    const failed = { kind: 'unreachable', origin: ADDRESS } as const;
    const d = highlighting('ready', {
      existing: false,
      page: SAVED,
      kind: 'article',
      skipped: [],
      afterSaveFailed: failed,
    });
    expect(await saveFromMenu(CLICK, null, d)).toEqual({ notHighlighted: failed });
  });

  it('says so when the page is in the Bin', async () => {
    const d = highlighting('saved', { existing: true, page: { ...SAVED, state: 'trashed' } });
    expect(await saveFromMenu(CLICK, null, d)).toBe('in-bin');
  });

  it('runs ⌃⇧H in the tab’s top frame, and ignores it again while the first runs', async () => {
    const d = highlighting('saved');
    let finish!: () => void;
    const lookedUp = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const answer = d.answer.getMockImplementation();
    d.answer.mockImplementation(async (request: { kind: string }) => {
      if (request.kind === 'lookup') await lookedUp;
      return answer?.(request);
    });
    const find = vi.fn(() => Promise.resolve(null));
    const pill = vi.fn<MenuClickDeps['pill']>(() => Promise.resolve());
    const saving = new Set<string>();
    const press = () => onHighlightCommand({ id: 7, url: ADDRESS }, { ...d, find, pill, saving });
    const first = press();
    await vi.waitFor(() => {
      expect(d.answer).toHaveBeenCalledTimes(1);
    });
    await press();
    finish();
    await first;
    expect(find).toHaveBeenCalledTimes(1);
    expect(find).toHaveBeenCalledWith(CLICK, expect.any(String));
    expect(pill.mock.calls.map(([, view]) => view.words)).toEqual(['Saved']);
    expect(saving.size).toBe(0);
  });
});

describe('Save Link and Save Image from the menu', () => {
  const from = { address: ADDRESS, title: 'The story' };

  it('saves a link with the text the page shows for it', async () => {
    const d = deps();
    const click: MenuClick = {
      kind: 'link',
      tabId: 7,
      frameId: 0,
      address: 'https://example.org/next',
      selection: 'some selected words',
      page: from,
    };
    expect(await saveFromMenu(click, '  The   next\n story ', d)).toBe('saved');
    expect(d.answer).toHaveBeenCalledWith({
      kind: 'save-link',
      link: { address: 'https://example.org/next', text: 'The next story' },
      page: from,
    });
  });

  it('falls back to the selected text, then to none', async () => {
    const d = deps();
    const click: MenuClick = {
      kind: 'link',
      tabId: 7,
      frameId: 0,
      address: 'https://example.org/next',
      selection: 'Next story',
      page: from,
    };
    await saveFromMenu(click, null, d);
    await saveFromMenu({ ...click, selection: null }, '   ', d);
    expect(d.answer.mock.calls.map(([request]) => request)).toEqual([
      expect.objectContaining({ link: { address: click.address, text: 'Next story' } }),
      expect.objectContaining({ link: { address: click.address, text: null } }),
    ]);
  });

  it('saves an image with its alt text', async () => {
    const d = deps();
    const click: MenuClick = {
      kind: 'image',
      tabId: 7,
      frameId: 2,
      address: 'https://example.com/a.png',
      page: from,
    };
    await saveFromMenu(click, 'A red dot', d);
    expect(d.answer).toHaveBeenCalledWith({
      kind: 'save-image',
      tabId: 7,
      image: { address: 'https://example.com/a.png', alt: 'A red dot' },
      page: from,
    });
  });
});

describe('a link’s text', () => {
  it('is cut at a word near 200 characters', () => {
    const text = linkText(`${'word '.repeat(60)}end`);
    expect(text?.length).toBeLessThanOrEqual(201);
    expect(text?.endsWith('word…')).toBe(true);
  });

  it('is none when the page shows none', () => {
    expect(linkText(null)).toBeNull();
    expect(linkText(' \n ')).toBeNull();
  });
});

describe('the pill’s words', () => {
  it('says Saved, and goes after about a second and a half', () => {
    expect(pillFor('saved')).toEqual({ saved: true, words: 'Saved', hint: null, ms: 1500 });
  });

  it('says Saving… until the answer replaces it', () => {
    expect(pillFor('saving')).toEqual({ saved: false, words: 'Saving…', hint: null, ms: 60000 });
  });

  it.each([
    [
      new ProblemError({ kind: 'unreachable', origin: ADDRESS }),
      'Can’t connect to your Marfa',
      null,
    ],
    [
      new SignedOutError(true),
      'Your sign-in to Marfa ended',
      'To sign in again, click Marfa for Chrome in the toolbar.',
    ],
    [
      new SignedOutError(false),
      'Not connected to a Marfa',
      'To connect, click Marfa for Chrome in the toolbar.',
    ],
    [
      new ProblemError({ kind: 'no-image', needsAccess: true }),
      'Can’t get this image',
      'To save images from other sites, allow access to all sites in Settings.',
    ],
    [new ProblemError({ kind: 'no-image', needsAccess: false }), 'Can’t get this image', null],
    [new ProblemError({ kind: 'not-image' }), 'Can’t save this kind of image', null],
    [new ProblemError({ kind: 'image-too-large' }), 'This image is larger than 50 MB', null],
    [new ProblemError({ kind: 'no-type' }), 'No type to save this as', 'Choose one in Settings.'],
    [
      new ProblemError({ kind: 'not-allowed', type: 'core.link' }),
      'Not allowed to save this type',
      'Allow it in Marfa from Settings.',
    ],
    [
      new ProblemError({ kind: 'missing-field', field: 'Title' }),
      'Can’t save without Title',
      'Choose where it comes from in Settings.',
    ],
    [new ProblemError({ kind: 'not-saved', code: 'x' }), 'Your Marfa didn’t save this', null],
    [new Error('anything else'), 'Your Marfa didn’t save this', null],
  ])('names the problem: %s', (error, words, hint) => {
    expect(pillFor({ error })).toEqual({ saved: false, words, hint, ms: 5000 });
  });

  it.each([
    ['none', 'Select text to highlight'],
    ['field', 'Can’t highlight text you’re editing'],
    ['frame', 'Can’t highlight text in this part of the page'],
    ['too-long', 'This selection is too long to highlight'],
  ] as const)('names a selection it can’t highlight: %s', (unselected, words) => {
    expect(pillFor({ unselected })).toEqual({ saved: false, words, hint: null, ms: 5000 });
  });

  it('says the page is saved but not the highlight, and why when it knows', () => {
    const words = 'The page is saved, but not the highlight';
    expect(pillFor({ notHighlighted: { kind: 'unreachable', origin: ADDRESS } })).toMatchObject({
      words,
      hint: 'Can’t connect to your Marfa.',
    });
    expect(pillFor({ notHighlighted: { kind: 'not-allowed', type: null } })).toMatchObject({
      words,
      hint: 'Allow it in Marfa from Settings.',
    });
    expect(pillFor({ notHighlighted: null })).toMatchObject({ words, hint: null });
    expect(pillFor({ error: new ProblemError({ kind: 'highlights-off' }) })).toMatchObject({
      words: 'Highlights are turned off',
      hint: 'Turn them on in Settings.',
    });
  });

  it('names a page it can’t save, and a page in the Bin', () => {
    expect(pillFor('unreadable')).toMatchObject({ saved: false, words: 'Can’t save this page' });
    expect(pillFor('in-bin')).toMatchObject({
      saved: false,
      words: 'This page is in the Bin',
      hint: 'To restore it, click Marfa for Chrome in the toolbar.',
    });
  });
});

describe('a menu click, from start to pill', () => {
  it('finds what was clicked, saves it and shows the pill in the frame clicked', async () => {
    const d = deps();
    const find = vi.fn(() => Promise.resolve('A red dot'));
    const pill = vi.fn(() => Promise.resolve());
    await onMenuClick(
      { menuItemId: 'save-image', srcUrl: 'https://example.com/a.png', frameId: 2 },
      { id: 7, url: ADDRESS, title: 'The story' },
      { ...d, find, pill, saving: new Set() },
    );
    expect(find).toHaveBeenCalledWith(expect.objectContaining({ kind: 'image', frameId: 2 }), ID);
    expect(d.answer).toHaveBeenCalledWith(
      expect.objectContaining({
        image: { address: 'https://example.com/a.png', alt: 'A red dot' },
      }),
    );
    expect(pill.mock.calls).toEqual([
      [expect.objectContaining({ frameId: 2 }), pillFor('saving'), ID],
      [expect.objectContaining({ frameId: 2 }), pillFor('saved'), ID],
    ]);
  });

  it('ignores Save Image again for the same image in the same tab while the first saves', async () => {
    const d = deps();
    let answer!: () => void;
    d.answer.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = () => {
            resolve({ id: ID });
          };
        }),
    );
    const pill = vi.fn<MenuClickDeps['pill']>(() => Promise.resolve());
    const click = () =>
      onMenuClick(
        { menuItemId: 'save-image', srcUrl: 'https://example.com/a.png', frameId: 2 },
        { id: 7, url: ADDRESS },
        { ...d, find: () => Promise.resolve(null), pill, saving },
      );
    const saving = new Set<string>();
    const first = click();
    await vi.waitFor(() => {
      expect(d.answer).toHaveBeenCalledTimes(1);
    });
    await click();
    expect(d.answer).toHaveBeenCalledTimes(1);
    answer();
    await first;
    expect(pill.mock.calls.map(([, view]) => view.words)).toEqual(['Saving…', 'Saved']);
    await click();
    expect(d.answer).toHaveBeenCalledTimes(2);
  });

  it('saves the same image from another tab while the first saves', async () => {
    const d = deps();
    d.answer.mockImplementation(() => new Promise(() => undefined));
    const saving = new Set<string>();
    const click = (id: number) => {
      void onMenuClick(
        { menuItemId: 'save-image', srcUrl: 'https://example.com/a.png' },
        { id, url: ADDRESS },
        { ...d, find: () => Promise.resolve(null), pill: () => Promise.resolve(), saving },
      );
    };
    click(7);
    click(8);
    await vi.waitFor(() => {
      expect(d.answer).toHaveBeenCalledTimes(2);
    });
  });

  it('saves without what was clicked when the page can’t be reached, and shows the problem', async () => {
    const d = deps();
    d.answer.mockRejectedValue(new ProblemError({ kind: 'no-image', needsAccess: true }));
    const pill = vi.fn(() => Promise.resolve());
    await onMenuClick(
      { menuItemId: 'save-image', srcUrl: 'https://example.org/a.png' },
      { id: 7, url: ADDRESS },
      {
        ...d,
        find: () => Promise.reject(new Error('Cannot access contents')),
        pill,
        saving: new Set(),
      },
    );
    expect(pill).toHaveBeenLastCalledWith(
      expect.anything(),
      pillFor({ error: new ProblemError({ kind: 'no-image', needsAccess: true }) }),
      ID,
    );
  });

  it('does nothing for a click it does not know, and never throws for a pill it can’t draw', async () => {
    const d = deps();
    const pill = vi.fn(() => Promise.reject(new Error('Cannot access contents')));
    await onMenuClick(
      { menuItemId: 'other' },
      { id: 7 },
      { ...d, find: vi.fn(), pill, saving: new Set() },
    );
    expect(d.answer).not.toHaveBeenCalled();
    await expect(
      onMenuClick(
        { menuItemId: 'save-page', pageUrl: ADDRESS },
        { id: 7 },
        { ...d, find: () => Promise.resolve(null), pill, saving: new Set() },
      ),
    ).resolves.toBeUndefined();
  });
});
