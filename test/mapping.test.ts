import { describe, expect, it } from 'vitest';
import { fieldRows, kindsView, mapItem, resolveKind, type FieldRow } from '../lib/mapping';
import { defaultKind, type KindSettings } from '../lib/settings';
import type { Values } from '../lib/sources';
import { typeCatalog, type Field, type ResolvedType } from '../lib/types';
import { SHIPPED } from './fixtures/types';

const catalog = typeCatalog(SHIPPED);
const FULL = SHIPPED.map((type) => `${type.id}:write`).join(' ');

function type(id: string) {
  const found = catalog.get(id);
  if (found === undefined) throw new Error(`no ${id}`);
  return found;
}

function withField(id: string, name: string, change: Partial<Field>): ResolvedType {
  const base = type(id);
  const field = base.fields.get(name);
  if (field === undefined) throw new Error(`no ${name}`);
  return { ...base, fields: new Map([...base.fields, [name, { ...field, ...change }]]) };
}

function rowOf(rows: FieldRow[], field: string): FieldRow {
  const row = rows.find((each) => each.field === field);
  if (row === undefined) throw new Error(`no ${field}`);
  return row;
}

const PAGE: Values = {
  page_address: 'https://example.com/story',
  page_title: 'A story',
  page_description: 'What happened',
  page_author: 'Ada Lovelace',
  page_date: '12 December 2026',
  page_image: 'https://example.com/story.jpg',
  page_language: 'en-GB',
  site_name: 'Example',
  your_note: 'Read later',
};

function settings(change: Partial<KindSettings> = {}, kind: 'page' | 'article' = 'page') {
  return { ...defaultKind(kind), ...change };
}

describe('mapItem', () => {
  it('fills a Bookmark from the page by field name, leaving the body empty', () => {
    const { item, skipped } = mapItem({
      kind: 'page',
      settings: settings(),
      type: type('core.bookmark'),
      values: PAGE,
    });
    expect(item).toEqual({
      type: 'core.bookmark',
      tier: 'library',
      properties: {
        url: 'https://example.com/story',
        title: 'A story',
        description: 'What happened',
        author: 'Ada Lovelace',
        published_at: '2026-12-12T00:00:00.000Z',
        image_url: 'https://example.com/story.jpg',
        language: 'en-GB',
        notes: 'Read later',
      },
    });
    expect(skipped).toEqual([]);
  });

  it('fills an Article with its Markdown, word count and publisher', () => {
    const { item } = mapItem({
      kind: 'article',
      settings: settings({}, 'article'),
      type: type('core.media.article'),
      values: { ...PAGE, article_text: '# A story\n\nIt was.', word_count: 3 },
    });
    expect(item.type).toBe('core.media.article');
    expect(item.properties).toMatchObject({
      body: '# A story\n\nIt was.',
      word_count: 3,
      publisher: 'Example',
      url: 'https://example.com/story',
    });
    expect(item.properties).not.toHaveProperty('progress');
    expect(item.properties).not.toHaveProperty('rating');
  });

  it('leaves out empty values and values that do not fit their field', () => {
    const { item, skipped } = mapItem({
      kind: 'page',
      settings: settings(),
      type: type('core.bookmark'),
      values: {
        page_address: 'https://example.com/',
        page_title: '',
        page_image: 'not an address',
        page_language: 'English',
        page_date: 'sometime soon',
      },
    });
    expect(item.properties).toEqual({ url: 'https://example.com/' });
    expect(skipped.sort()).toEqual(['image_url', 'language', 'published_at']);
  });

  it.each([
    ['2026-12-12', '2026-12-12T00:00:00.000Z'],
    ['2026-12-12T09:30:00+01:00', '2026-12-12T08:30:00.000Z'],
    ['1765531800', '2025-12-12T09:30:00.000Z'],
    ['Sat, 12 Dec 2026 09:30:00 GMT', '2026-12-12T09:30:00.000Z'],
  ])('reads the date %s', (date, expected) => {
    const { item } = mapItem({
      kind: 'page',
      settings: settings(),
      type: type('core.bookmark'),
      values: { ...PAGE, page_date: date },
    });
    expect(item.properties.published_at).toBe(expected);
  });

  it('renders a template, with an unknown name giving empty text', () => {
    const { item } = mapItem({
      kind: 'page',
      settings: settings({
        fields: {
          title: { template: '{{ page_title }} ({{ site_name }}){{ no_such_value }}' },
          description: { template: '{{ nothing_here }}' },
        },
      }),
      type: type('core.bookmark'),
      values: PAGE,
    });
    expect(item.properties.title).toBe('A story (Example)');
    expect(item.properties).not.toHaveProperty('description');
  });

  it('coerces fixed values to the field, within its limits', () => {
    const article = (fields: KindSettings['fields']) =>
      mapItem({
        kind: 'article',
        settings: settings({ fields }, 'article'),
        type: type('core.media.article'),
        values: PAGE,
      });
    expect(
      article({ rating: { fixed: '4' }, progress: { fixed: 'planned' } }).item.properties,
    ).toMatchObject({ rating: 4, progress: 'planned' });
    const wrong = article({ rating: { fixed: '9' }, progress: { fixed: 'someday' } });
    expect(wrong.item.properties).not.toHaveProperty('rating');
    expect(wrong.item.properties).not.toHaveProperty('progress');
    expect(wrong.skipped.sort()).toEqual(['progress', 'rating']);
  });

  it('cuts a string to the field’s longest value, counting characters', () => {
    const { item } = mapItem({
      kind: 'page',
      settings: settings(),
      type: withField('core.bookmark', 'title', { maxLength: 3 }),
      values: { ...PAGE, page_title: '😀😀😀😀' },
    });
    expect(item.properties.title).toBe('😀😀😀');
  });

  it('keeps a locked field on its value whatever is stored', () => {
    const { item } = mapItem({
      kind: 'page',
      settings: settings({ fields: { url: { fixed: 'https://elsewhere.example/' } } }),
      type: type('core.bookmark'),
      values: PAGE,
    });
    expect(item.properties.url).toBe('https://example.com/story');
  });

  it('ignores a stored field the type no longer has, and a source that no longer fits', () => {
    const { item } = mapItem({
      kind: 'page',
      settings: settings({
        fields: { headline: { from: 'page_title' }, image_url: { from: 'page_title' } },
      }),
      type: type('core.bookmark'),
      values: PAGE,
    });
    expect(item.properties).not.toHaveProperty('headline');
    expect(item.properties.image_url).toBe('https://example.com/story.jpg');
  });

  it('leaves out a field set to Nothing', () => {
    const { item } = mapItem({
      kind: 'page',
      settings: settings({ fields: { author: null } }),
      type: type('core.bookmark'),
      values: PAGE,
    });
    expect(item.properties).not.toHaveProperty('author');
  });

  it('puts the item in its collection with its tags, and takes the popup’s choices over them', () => {
    const collection = '01a28f80-63af-71a6-a2d6-116a69ebe48c';
    const chosen = '01a28f80-63af-71a6-a2d6-116a69ebe48d';
    const base = {
      kind: 'page' as const,
      settings: settings({ tier: 'feed', collection, tags: ['reading'] }),
      type: type('core.bookmark'),
      values: PAGE,
    };
    expect(mapItem(base).item).toMatchObject({
      tier: 'feed',
      tags: ['reading'],
      edges: { 'in-collection': [collection] },
    });
    const { item } = mapItem({
      ...base,
      placement: { tier: 'library', collection: chosen, tags: [' later ', 'later'] },
    });
    expect(item).toMatchObject({
      tier: 'library',
      tags: ['later'],
      edges: { 'in-collection': [chosen] },
    });
    const none = mapItem({ ...base, placement: { collection: null, tags: [] } }).item;
    expect(none).not.toHaveProperty('edges');
    expect(none).not.toHaveProperty('tags');
  });

  it('gives a highlight its page’s tier when set to Same as Page', () => {
    const { item } = mapItem({
      kind: 'highlight',
      settings: defaultKind('highlight'),
      type: type('core.highlight'),
      values: {
        ...PAGE,
        your_selection: 'It was.',
        chosen_color: 'green',
        anchor_exact: 'It was.',
        anchor_locator: 'none',
      },
      pageTier: 'feed',
    });
    expect(item).toEqual({
      type: 'core.highlight',
      tier: 'feed',
      properties: {
        text: 'It was.',
        color: 'green',
        note: 'Read later',
        exact: 'It was.',
        locator_type: 'none',
      },
    });
  });

  it('leaves out a color the field does not take', () => {
    const { item, skipped } = mapItem({
      kind: 'highlight',
      settings: defaultKind('highlight'),
      type: type('core.highlight'),
      values: { your_selection: 'It was.', chosen_color: 'magenta' },
    });
    expect(item.properties).toEqual({ text: 'It was.' });
    expect(skipped).toEqual(['color']);
  });
});

describe('fieldRows', () => {
  it('offers each field only the sources that fit it', () => {
    const rows = fieldRows('page', settings(), type('core.bookmark'));
    const row = (field: string) => rowOf(rows, field);
    expect(row('url')).toMatchObject({ locked: true, source: { from: 'page_address' } });
    expect(row('published_at').sources).toEqual({
      values: ['page_date'],
      fixed: true,
      template: false,
      nothing: true,
    });
    expect(row('image_url').sources.values).toEqual(['page_address', 'page_image']);
    expect(row('body').source).toBeNull();
    expect(row('thumbnail').sources).toEqual({
      values: [],
      fixed: false,
      template: false,
      nothing: true,
    });
    expect(row('title').sources.values).not.toContain('link_text');
  });

  it('lists no field only the extension fills', () => {
    const rows = fieldRows('image', defaultKind('image'), type('core.file.image'));
    expect(rows.map((row) => row.field)).not.toContain('blob_ref');
    expect(rows.find((row) => row.field === 'url')).toMatchObject({
      locked: true,
      source: { from: 'image_address' },
    });
  });

  it('never sets a required field to Nothing', () => {
    const required = withField('core.bookmark', 'author', { required: true });
    const row = rowOf(
      fieldRows('page', settings({ fields: { author: null } }), required),
      'author',
    );
    expect(row.sources.nothing).toBe(false);
    expect(row.source).toEqual({ from: 'page_author' });
  });
});

describe('resolveKind', () => {
  it('uses the chosen type when Marfa has it and it suits the kind', () => {
    expect(resolveKind('page', settings({ type: 'core.media.article' }), catalog)).toEqual({
      type: type('core.media.article'),
      settings: settings({ type: 'core.media.article' }),
    });
  });

  it('falls back to the default type, and says why, when the chosen one is gone', () => {
    const resolved = resolveKind(
      'page',
      settings({ type: 'acme.clipping', fields: { title: { fixed: 'x' } } }),
      catalog,
    );
    expect(resolved).toMatchObject({
      type: { id: 'core.bookmark' },
      settings: { type: 'core.bookmark', fields: {} },
      fallback: { from: 'acme.clipping', reason: 'missing' },
    });
  });

  it('falls back when the chosen type no longer suits the kind', () => {
    expect(resolveKind('page', settings({ type: 'core.collection' }), catalog)).toMatchObject({
      type: { id: 'core.bookmark' },
      fallback: { from: 'core.collection', reason: 'unsuitable' },
    });
  });

  it('finds no type when neither the chosen nor the default one is there', () => {
    const bare = typeCatalog(SHIPPED.filter((each) => each.id !== 'core.bookmark'));
    expect(resolveKind('page', settings({ type: 'acme.clipping' }), bare)).toEqual({
      type: null,
      fallback: { from: 'acme.clipping', reason: 'missing' },
    });
  });
});

describe('kindsView', () => {
  it('describes each kind for Settings, with what the extension can write', () => {
    const scope = FULL.replace('core.media.article:write', '');
    const view = kindsView(
      {
        kinds: {
          page: settings(),
          article: settings({}, 'article'),
          highlight: defaultKind('highlight'),
          image: defaultKind('image'),
          link: defaultKind('link'),
        },
        articleText: false,
        highlights: { showOnPages: true, showBarOnSelection: true, defaultColor: 'yellow' },
      },
      catalog,
      scope,
    );
    expect(view.page.type).toMatchObject({
      id: 'core.bookmark',
      label: 'Bookmark',
      canWrite: true,
    });
    expect(view.article.type).toMatchObject({ id: 'core.media.article', canWrite: false });
    expect(view.page.choices.map((choice) => choice.id)).toEqual([
      'core.media.article',
      'core.bookmark',
      'core.media',
    ]);
    expect(view.image.choices.map((choice) => choice.id)).toEqual(['core.file', 'core.file.image']);
    expect(view.highlight.choices.map((choice) => choice.id)).toEqual(['core.highlight']);
  });
});
