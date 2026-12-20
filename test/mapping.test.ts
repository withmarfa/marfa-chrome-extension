import { describe, expect, it } from 'vitest';
import {
  fieldRows,
  kindsView,
  mapItem,
  resolveKind,
  templateProblemFor,
  withType,
  type FieldRow,
} from '../lib/mapping';
import { defaultKind, type KindSettings, type Settings } from '../lib/settings';
import type { Values } from '../lib/sources';
import { typeCatalog, type Field, type ResolvedType } from '../lib/types';
import { SHIPPED } from './fixtures/types';

const catalog = typeCatalog(SHIPPED);
const NONE = new Set<string>();
const COLLECTION = '01a28f80-63af-71a6-a2d6-116a69ebe48c';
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

  it('gives a required title the page’s address when the page has no title', () => {
    const { item, missing } = mapItem({
      kind: 'page',
      settings: settings({ type: 'core.media.article' }),
      type: type('core.media.article'),
      values: { page_address: 'https://example.com/untitled' },
    });
    expect(item.properties).toMatchObject({ title: 'https://example.com/untitled' });
    expect(missing).toEqual([]);
  });

  it('names the required fields nothing fills, including those a plugin’s type inherits', () => {
    const { item, missing } = mapItem({
      kind: 'page',
      settings: settings({ type: 'rss.entry' }),
      type: type('rss.entry'),
      values: PAGE,
    });
    expect(item.properties).toMatchObject({ url: 'https://example.com/story', title: 'A story' });
    expect(missing.sort()).toEqual(['entry_id', 'feed_hash', 'feed_origin']);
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
    ['2026-12-12T00:30:00+05:30', '2026-12-11T19:00:00.000Z'],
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

  it('renders a template from the kind’s values, a value the page lacks giving nothing', () => {
    const { item, skipped } = mapItem({
      kind: 'page',
      settings: settings({
        fields: {
          title: { template: '{{ page_title }} ({{ site_name }}){{ page_author }}' },
          description: { template: '{{ page_description }}' },
        },
      }),
      type: type('core.bookmark'),
      values: { ...PAGE, page_author: undefined, page_description: undefined },
    });
    expect(item.properties.title).toBe('A story (Example)');
    expect(item.properties).not.toHaveProperty('description');
    expect(skipped).toEqual([]);
  });

  it.each([
    ['{{ no_such_value }}', 'page'],
    ['{{ page_title | upper }}', 'page'],
    ['{% if page_title %}{{ page_title }}{% endif %}', 'page'],
    ['{{ page_title', 'page'],
    ['{{ article_text }}', 'article'],
    ['{{ word_count }} words', 'article'],
    ['{{ link_text }}', 'page'],
  ] as const)('leaves out a field whose template can’t be used: %s', (template, kind) => {
    const { item, skipped } = mapItem({
      kind,
      settings: settings({ fields: { description: { template } } }, kind),
      type: type(kind === 'page' ? 'core.bookmark' : 'core.media.article'),
      values: { ...PAGE, article_text: 'It was.', word_count: 2, link_text: 'Next' },
    });
    expect(item.properties).not.toHaveProperty('description');
    expect(skipped).toEqual(['description']);
  });

  it('takes the date a page states for a date field, whatever its offset', () => {
    const dated = withField('core.bookmark', 'published_at', { type: 'date' });
    const day = (page_date: string) =>
      mapItem({ kind: 'page', settings: settings(), type: dated, values: { ...PAGE, page_date } })
        .item.properties.published_at;
    expect(day('2026-12-12T00:30:00+05:30')).toBe('2026-12-12');
    expect(day('2026-12-12T23:30:00-08:00')).toBe('2026-12-12');
    expect(day('Sat, 12 Dec 2026 23:30:00 -0500')).toBe('2026-12-12');
    expect(day('12 December 2026')).toBe('2026-12-12');
    expect(day('2026-02-30T10:00:00Z')).toBeUndefined();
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

  it('keeps a highlight’s quote and context exactly as read, whitespace at their ends included', () => {
    const { item } = mapItem({
      kind: 'highlight',
      settings: defaultKind('highlight'),
      type: type('core.highlight'),
      values: {
        your_selection: '  It was. ',
        anchor_exact: 'It was.',
        anchor_prefix: 'the soil should dry out first. ',
        anchor_suffix: '   ',
      },
    });
    expect(item.properties).toEqual({
      text: 'It was.',
      exact: 'It was.',
      prefix: 'the soil should dry out first. ',
      suffix: '   ',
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
    expect(resolveKind('page', settings({ type: 'core.media.article' }), catalog, NONE)).toEqual({
      type: type('core.media.article'),
      settings: settings({ type: 'core.media.article' }),
    });
  });

  it('falls back to the default type, and says why, when the chosen one is gone', () => {
    const resolved = resolveKind(
      'page',
      settings({ type: 'acme.clipping', fields: { title: { fixed: 'x' } } }),
      catalog,
      NONE,
    );
    expect(resolved).toMatchObject({
      type: { id: 'core.bookmark' },
      settings: { type: 'core.bookmark', fields: { title: { fixed: 'x' } } },
      fallback: { from: 'acme.clipping', reason: 'missing' },
    });
  });

  it('falls back when the chosen type no longer suits the kind', () => {
    expect(resolveKind('page', settings({ type: 'core.collection' }), catalog, NONE)).toMatchObject(
      {
        type: { id: 'core.bookmark' },
        fallback: { from: 'core.collection', reason: 'unsuitable' },
      },
    );
  });

  it('finds no type when neither the chosen nor the default one is there', () => {
    const bare = typeCatalog(SHIPPED.filter((each) => each.id !== 'core.bookmark'));
    expect(resolveKind('page', settings({ type: 'acme.clipping' }), bare, NONE)).toEqual({
      type: null,
      settings: settings({ type: 'acme.clipping' }),
      fallback: { from: 'acme.clipping', reason: 'missing' },
    });
  });

  it('saves to None, and says so, when the chosen collection isn’t in this Marfa', () => {
    const chosen = settings({ collection: COLLECTION });
    expect(resolveKind('page', chosen, catalog, new Set([COLLECTION]))).toEqual({
      type: type('core.bookmark'),
      settings: chosen,
    });
    expect(resolveKind('page', chosen, catalog, NONE)).toEqual({
      type: type('core.bookmark'),
      settings: settings(),
      missingCollection: COLLECTION,
    });
  });
});

describe('withType', () => {
  it('keeps the field choices that still fit, and drops the rest', () => {
    const chosen = settings({
      fields: {
        title: { template: '{{ page_title }} ({{ site_name }})' },
        published_at: { fixed: '2026-12-12' },
        source_title: { from: 'site_name' },
        author: null,
      },
    });
    expect(withType('page', chosen, catalog, 'core.media.article').fields).toEqual({
      title: { template: '{{ page_title }} ({{ site_name }})' },
      published_at: { fixed: '2026-12-12' },
      author: null,
    });
  });

  it('drops a choice whose field is of another kind on the new type', () => {
    const changed = new Map(catalog);
    changed.set(
      'core.media.article',
      withField('core.media.article', 'published_at', { type: 'date' }),
    );
    const chosen = settings({ fields: { published_at: { fixed: '2026-12-12' } } });
    expect(withType('page', chosen, changed, 'core.media.article').fields).toEqual({});
  });

  it('drops Nothing for a field the new type requires', () => {
    const chosen = settings({ fields: { title: null } });
    expect(withType('page', chosen, catalog, 'core.media.article').fields).toEqual({});
  });
});

describe('templateProblemFor', () => {
  it.each([
    ['page', '{{ page_title }} by {{page_author}}', null],
    ['page', 'Plain text', null],
    ['page', '{{ no_such_value }}', 'There’s no value named “no_such_value”.'],
    ['article', '{{ article_text }}', 'There’s no value named “article_text”.'],
    ['link', '{{ image_alt_text }}', 'There’s no value named “image_alt_text”.'],
    ['page', '{{ page_title | upper }}', expect.stringContaining('only insert values')],
    ['page', '{% if page_title %}yes{% endif %}', expect.stringContaining('only insert values')],
    ['page', '{# note #}{{ page_title }}', expect.stringContaining('only insert values')],
    ['page', '{{ page_title', expect.stringContaining('only insert values')],
    ['page', 'page_title }}', expect.stringContaining('only insert values')],
  ] as const)('for %s, %s', (kind, template, problem) => {
    expect(templateProblemFor(kind, template)).toEqual(problem);
  });
});

function allKinds(change: Partial<Settings['kinds']> = {}): Settings {
  return {
    kinds: {
      page: settings(),
      article: settings({}, 'article'),
      highlight: defaultKind('highlight'),
      image: defaultKind('image'),
      link: defaultKind('link'),
      ...change,
    },
    articleText: false,
    highlights: { showOnPages: true, showBarOnSelection: true, defaultColor: 'yellow' },
  };
}

describe('kindsView', () => {
  it('describes each kind for Settings, with what the extension can write', () => {
    const scope = FULL.replace('core.media.article:write', '');
    const view = kindsView(allKinds(), catalog, NONE, scope);
    expect(view.page.type).toMatchObject({
      id: 'core.bookmark',
      label: 'Bookmark',
      canWrite: true,
    });
    expect(view.article.type).toMatchObject({ id: 'core.media.article', canWrite: false });
    expect(view.page.missing).toEqual([]);
    expect(view.highlight.choices.map((choice) => choice.id)).toEqual(['core.highlight']);
    expect(view.image.choices.map((choice) => choice.id)).toContain('core.file.image');
    expect(view.image.choices.map((choice) => choice.id)).not.toContain('core.bookmark');
  });

  it('offers Image only the image file type and the types that extend it', () => {
    const ids = kindsView(allKinds(), catalog, NONE, FULL).image.choices.map((c) => c.id);
    expect(ids).toEqual(['core.file.image', 'rss.picture']);
  });

  it.each(['page', 'article', 'link'] as const)(
    'offers %s no type an item can be in, such as Series',
    (kind) => {
      const ids = kindsView(allKinds(), catalog, NONE, FULL)[kind].choices.map((c) => c.id);
      expect(ids).toEqual(expect.arrayContaining(['core.bookmark', 'core.media.article']));
      for (const container of ['core.media.series', 'core.media.album', 'core.collection']) {
        expect(ids).not.toContain(container);
      }
    },
  );

  it('flags a required field the mapping can’t fill', () => {
    const view = kindsView(
      allKinds({
        page: settings({ type: 'rss.entry', fields: { entry_id: { template: '{{ nope }}' } } }),
        article: settings({ fields: { title: { fixed: '' } } }, 'article'),
      }),
      catalog,
      NONE,
      FULL,
    );
    expect(view.page.missing.sort()).toEqual(['entry_id', 'feed_hash', 'feed_origin']);
    expect(view.article.missing).toEqual([]);
  });

  it('flags a required field set to a blank fixed value or template, as the save would', () => {
    const view = kindsView(
      allKinds({
        page: settings({
          type: 'rss.entry',
          fields: { entry_id: { fixed: ' ' }, feed_hash: { template: '  ' } },
        }),
      }),
      catalog,
      NONE,
      FULL,
    );
    expect(view.page.missing).toEqual(expect.arrayContaining(['entry_id', 'feed_hash']));
  });

  it('says when a kind’s collection isn’t in this Marfa', () => {
    const chosen = allKinds({ link: { ...defaultKind('link'), collection: COLLECTION } });
    expect(kindsView(chosen, catalog, NONE, FULL).link).toMatchObject({
      collection: null,
      missingCollection: COLLECTION,
    });
    const found = kindsView(chosen, catalog, new Set([COLLECTION]), FULL).link;
    expect(found.collection).toBe(COLLECTION);
    expect(found).not.toHaveProperty('missingCollection');
  });
});
