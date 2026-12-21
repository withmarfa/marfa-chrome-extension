import { describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  cleanTags,
  defaultKind,
  DEFAULT_HIGHLIGHTS,
  kindKey,
  loadSettings,
  readKind,
  saveArticleText,
  saveHighlights,
  saveKind,
  TooLargeError,
  type SyncArea,
} from '../lib/settings';

const COLLECTION = '01a28f80-63af-71a6-a2d6-116a69ebe48c';

function area(stored: Record<string, unknown>): SyncArea {
  return { get: () => Promise.resolve(stored), set: vi.fn(() => Promise.resolve()) };
}

describe('loadSettings', () => {
  it('starts every kind at its default', async () => {
    const settings = await loadSettings(area({}));
    expect(settings.kinds.page).toEqual({
      enabled: true,
      type: 'core.bookmark',
      tier: 'library',
      collection: null,
      tags: [],
      fields: {},
    });
    expect(settings.kinds.article.type).toBe('core.media.article');
    expect(settings.kinds.highlight).toMatchObject({ type: 'core.highlight', tier: 'page' });
    expect(settings.kinds.image.type).toBe('core.file.image');
    expect(settings.kinds.link).toMatchObject({ type: 'core.bookmark', tier: 'feed' });
    expect(settings.articleText).toBe(false);
    expect(settings.highlights).toEqual(DEFAULT_HIGHLIGHTS);
  });

  it('keeps sync storage it can’t read at the defaults', async () => {
    const broken = { get: () => Promise.reject(new Error('quota')), set: vi.fn() };
    expect((await loadSettings(broken)).kinds.page).toEqual(defaultKind('page'));
    const nonsense = {
      get: () => Promise.resolve(null as unknown as Record<string, unknown>),
      set: vi.fn(),
    };
    expect((await loadSettings(nonsense)).kinds.page).toEqual(defaultKind('page'));
  });

  it('reads each member on its own, so one bad member costs only itself', async () => {
    const settings = await loadSettings(
      area({
        [kindKey('page')]: {
          enabled: false,
          type: 'Not A Type',
          tier: 'feed',
          collection: COLLECTION.toUpperCase(),
          tags: [' reading ', 'reading', '', 42, 'x'.repeat(129)],
          fields: {
            title: { template: '{{ page_title }}' },
            author: null,
            description: { from: 'link_text' },
            notes: { from: 'your_note', fixed: 'both' },
            BadName: { fixed: 'x' },
            image_url: 'page_image',
          },
          later: 'a member from a newer version',
        },
        [kindKey('link')]: 'corrupt',
        [kindKey('highlight')]: { type: 'acme.mark', tier: 'feed' },
        articleText: 'yes',
        highlights: { showOnPages: false, defaultColor: 'magenta' },
      }),
    );
    expect(settings.kinds.page).toEqual({
      enabled: true,
      type: 'core.bookmark',
      tier: 'feed',
      collection: COLLECTION,
      tags: ['reading'],
      fields: { title: { template: '{{ page_title }}' }, author: null },
    });
    expect(settings.kinds.link).toEqual(defaultKind('link'));
    expect(settings.kinds.highlight).toMatchObject({ type: 'core.highlight', tier: 'feed' });
    expect(settings.articleText).toBe(false);
    expect(settings.highlights).toEqual({ ...DEFAULT_HIGHLIGHTS, showOnPages: false });
  });

  it('keeps a kind turned off, except Page', () => {
    expect(readKind('image', { enabled: false }).enabled).toBe(false);
    expect(readKind('page', { enabled: false }).enabled).toBe(true);
  });

  it('keeps at most 100 tags', () => {
    const tags = Array.from({ length: 120 }, (_, index) => `tag${String(index)}`);
    expect(readKind('page', { tags }).tags).toHaveLength(100);
  });
});

describe('cleanTags', () => {
  it('keeps the tags Marfa takes, trimmed and each once', () => {
    expect(cleanTags([' reading ', 'reading', '\uFEFF', 'a.b', '😀'.repeat(128), 'x'])).toEqual([
      'reading',
      '\uFEFF',
      'a.b',
      '😀'.repeat(128),
      'x',
    ]);
  });

  it.each([
    ['empty', ''],
    ['blank', ' \t\n'],
    ['blank in Unicode’s sense, as Marfa reads it', '\t\u00A0\u2003\u0085\u3000'],
    ['a dot', '.'],
    ['two dots', ' .. '],
    ['too long', '😀'.repeat(129)],
  ])('drops a tag that is %s', (_, tag) => {
    expect(cleanTags([tag, 'kept'])).toEqual(['kept']);
  });

  it('trims the space JavaScript leaves, such as U+0085', () => {
    expect(cleanTags(['\u0085news\u0085'])).toEqual(['news']);
  });
});

describe('saving', () => {
  it('saves each kind under its own key in sync storage and reads it back', async () => {
    const sync = fakeBrowser.storage.sync;
    const page = {
      ...defaultKind('page'),
      tags: ['later'],
      fields: { body: { from: 'article_text' } },
    };
    await saveKind(sync, 'page', { ...page, fields: { title: { fixed: 'Saved' } } });
    await saveHighlights(sync, { ...DEFAULT_HIGHLIGHTS, defaultColor: 'blue' });
    await saveArticleText(sync, true);
    const settings = await loadSettings(sync);
    expect(settings.kinds.page.fields).toEqual({ title: { fixed: 'Saved' } });
    expect(settings.kinds.page.tags).toEqual(['later']);
    expect(settings.highlights.defaultColor).toBe('blue');
    expect(settings.articleText).toBe(true);
    expect(Object.keys(await sync.get(null))).toEqual(
      expect.arrayContaining(['kind.page', 'highlights', 'articleText']),
    );
  });

  it('refuses a kind too large for one key of sync storage', async () => {
    const set = vi.fn(() => Promise.resolve());
    const sync = { get: () => Promise.resolve({}), set };
    const huge = { ...defaultKind('page'), fields: { title: { template: 'x'.repeat(9000) } } };
    await expect(saveKind(sync, 'page', huge)).rejects.toBeInstanceOf(TooLargeError);
    expect(set).not.toHaveBeenCalled();
  });
});
