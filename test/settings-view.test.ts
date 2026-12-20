import { describe, expect, it } from 'vitest';
import { fieldRows, kindsView, type FieldRow, type KindView } from '../lib/mapping';
import { defaultKind, TooLargeError, type Settings } from '../lib/settings';
import { AskError } from '../lib/messages';
import {
  addTags,
  allowProblem,
  collectionChoices,
  fieldProblem,
  hashOf,
  holdsTyping,
  itemSubtitle,
  kindNotices,
  kindWarning,
  routeOf,
  saveProblem,
  shortcutRows,
  shownRows,
  sourceFromMenu,
  sourceOptions,
  sourceValue,
  tagSuggestions,
  viewsNote,
  withSource,
} from '../lib/settings-view';
import { KINDS } from '../lib/sources';
import { typeCatalog } from '../lib/types';
import { SHIPPED } from './fixtures/types';

const catalog = typeCatalog(SHIPPED);
const FULL = SHIPPED.map((type) => `${type.id}:write`).join(' ');

function settings(change: Partial<Settings['kinds']> = {}): Settings {
  return {
    kinds: {
      page: defaultKind('page'),
      article: defaultKind('article'),
      highlight: defaultKind('highlight'),
      image: defaultKind('image'),
      link: defaultKind('link'),
      ...change,
    },
    articleText: false,
    highlights: { showOnPages: true, showBarOnSelection: true, defaultColor: 'yellow' },
  };
}

function pageRows(fields: Settings['kinds']['page']['fields'] = {}): FieldRow[] {
  const bookmark = catalog.get('core.bookmark');
  if (bookmark === undefined) throw new Error('no bookmark');
  return fieldRows('page', { ...defaultKind('page'), fields }, bookmark);
}

function row(rows: FieldRow[], field: string): FieldRow {
  const found = rows.find((each) => each.field === field);
  if (found === undefined) throw new Error(`no ${field}`);
  return found;
}

describe('a field’s source menu', () => {
  it('lists the page values, then Fixed Value and Template, then Nothing, as the design does', () => {
    const options = sourceOptions(row(pageRows(), 'description'));
    expect(options.map((option) => option.label)).toEqual([
      'Page Address',
      'Page Title',
      'Page Description',
      'Page Author',
      'Page Date',
      'Page Image',
      'Page Language',
      'Site Name',
      'Your Note',
      'Fixed Value',
      'Template',
      'Nothing',
    ]);
    expect(options.filter((option) => option.separator).map((option) => option.label)).toEqual([
      'Fixed Value',
      'Nothing',
    ]);
  });

  it('never offers Nothing for a required field', () => {
    const rows = kindsView(
      settings({ page: { ...defaultKind('page'), type: 'rss.entry' } }),
      catalog,
      new Set(),
      FULL,
    ).page.fields;
    const required = rows.filter((each) => each.required);
    expect(required.length).toBeGreaterThan(0);
    for (const each of required) {
      expect(sourceOptions(each).map((option) => option.value)).not.toContain('nothing');
    }
  });

  it('reads each choice back as the source it stands for', () => {
    for (const option of sourceOptions(row(pageRows(), 'description'))) {
      const source = sourceFromMenu('page', option.value, null);
      expect(sourceValue(source)).toBe(option.value);
    }
  });

  it('starts a template from the value the field came from, and keeps one already typed', () => {
    expect(sourceFromMenu('page', 'template', { from: 'page_title' })).toEqual({
      template: '{{ page_title }}',
    });
    expect(sourceFromMenu('article', 'template', { from: 'article_text' })).toEqual({
      template: '',
    });
    expect(sourceFromMenu('page', 'template', { template: 'Hi' })).toEqual({ template: 'Hi' });
    expect(sourceFromMenu('page', 'fixed', { from: 'page_title' })).toEqual({ fixed: '' });
  });

  it('refuses a value that names no source', () => {
    expect(() => sourceFromMenu('page', 'from:nope', null)).toThrow(RangeError);
  });

  it('changes one field and keeps the rest', () => {
    const before = { ...defaultKind('page'), fields: { title: { fixed: 'A' } } };
    expect(withSource(before, 'notes', null).fields).toEqual({
      title: { fixed: 'A' },
      notes: null,
    });
  });
});

describe('Show All', () => {
  it('hides the fields set to Nothing until Show All', () => {
    const rows = pageRows();
    const shown = shownRows(rows, false).map((each) => each.field);
    expect(shown).toContain('url');
    expect(shown).toContain('title');
    expect(shown).not.toContain('body');
    expect(shownRows(rows, true)).toHaveLength(rows.length);
  });

  it('puts the locked fields first', () => {
    const rows = pageRows();
    const locked = rows.filter((row) => row.locked).map((row) => row.field);
    expect(locked.length).toBeGreaterThan(0);
    expect(
      shownRows([...rows].reverse(), true)
        .slice(0, locked.length)
        .map((row) => row.field)
        .sort(),
    ).toEqual(locked.sort());
  });
});

describe('a field’s problem', () => {
  it('names a template’s problem as the owner types', () => {
    const rows = pageRows({ title: { template: '{{ nope }}' } });
    expect(fieldProblem('page', row(rows, 'title'), [])).toBe('There’s no value named “nope”.');
  });

  it('asks for a source for a required field the mapping can’t fill', () => {
    const view = kindsView(
      settings({ page: { ...defaultKind('page'), type: 'rss.entry' } }),
      catalog,
      new Set(),
      FULL,
    ).page;
    const [first] = view.missing;
    if (first === undefined) throw new Error('nothing missing');
    expect(fieldProblem('page', row(view.fields, first), view.missing)).toMatch(
      /^Marfa needs .+ to save\. Choose where it comes from\.$/,
    );
  });

  it('says nothing about a field that saves', () => {
    expect(fieldProblem('page', row(pageRows(), 'title'), [])).toBeNull();
  });
});

describe('a kind’s notices', () => {
  const view = (change: Partial<KindView>): KindView => ({
    ...kindsView(settings(), catalog, new Set(), FULL).link,
    ...change,
  });

  it('says when a type fell back, and why', () => {
    expect(
      kindNotices('link', view({ fallback: { from: 'acme.gone', reason: 'missing' } })),
    ).toEqual(['Your Marfa no longer has the type acme.gone, so links save as Bookmark.']);
    expect(
      kindNotices('page', view({ fallback: { from: 'core.note', reason: 'unsuitable' } })),
    ).toEqual(['The type core.note can’t hold pages, so pages save as Bookmark.']);
  });

  it('says when nothing can be saved', () => {
    expect(
      kindNotices('image', view({ type: null, fallback: { from: 'acme.x', reason: 'missing' } })),
    ).toEqual([
      'Your Marfa no longer has the type acme.x, and has no type to use instead, so Marfa for Chrome can’t save images.',
    ]);
  });

  it('says when the collection isn’t in this Marfa', () => {
    expect(kindNotices('link', view({ missingCollection: 'x' }))).toEqual([
      'The collection chosen before isn’t in this Marfa, so links go in no collection.',
    ]);
  });

  it('warns in Items when the type needs Allow in Marfa', () => {
    const scope = FULL.replace('core.bookmark:write', '');
    const link = kindsView(settings(), catalog, new Set(), scope).link;
    expect(kindWarning('link', link)).toBe('Can’t save Bookmark yet');
    expect(kindWarning('link', view({}))).toBeNull();
  });
});

describe('routes', () => {
  it.each(KINDS)('opens %s at its own address and back', (kind) => {
    expect(routeOf(hashOf(kind))).toBe(kind);
  });

  it('reads anything else as the list', () => {
    expect(routeOf('')).toBeNull();
    expect(routeOf('#nope')).toBeNull();
    expect(hashOf(null)).toBe('');
  });
});

describe('tags', () => {
  it('adds what was typed, split at commas, as Marfa takes tags', () => {
    expect(addTags(['web'], ' later , web,,reading ')).toEqual(['web', 'later', 'reading']);
  });

  it('suggests the owner’s tags not chosen yet, most used first', () => {
    expect(
      tagSuggestions(
        [
          { tag: 'web', count: 9 },
          { tag: 'later', count: 4 },
        ],
        ['web'],
      ),
    ).toEqual(['later']);
  });
});

describe('collections', () => {
  it('offers None first, and names a collection without a title', () => {
    expect(collectionChoices([{ id: 'a', title: null }])).toEqual([
      { id: null, label: 'None' },
      { id: 'a', label: 'Untitled' },
    ]);
  });
});

describe('shortcuts', () => {
  it('names the commands in the design’s words and order, and one with no keys', () => {
    expect(
      shortcutRows([
        { name: 'highlight-selection', shortcut: '', description: 'Highlight Selection' },
        { name: '_execute_action', shortcut: '⇧⌘S' },
      ]),
    ).toEqual([
      { name: '_execute_action', label: 'Save page', keys: '⇧⌘S' },
      { name: 'highlight-selection', label: 'Highlight selection', keys: null },
    ]);
  });
});

describe('the Items list', () => {
  it('shows a kind’s type under its name only when it says something more', () => {
    const views = kindsView(settings(), catalog, new Set(), FULL);
    expect(itemSubtitle('page', views.page)).toBe('Bookmark');
    expect(itemSubtitle('article', views.article)).toBe('Article');
    expect(itemSubtitle('highlight', views.highlight)).toBeNull();
    expect(itemSubtitle('image', views.image)).toBeNull();
    expect(itemSubtitle('link', null)).toBeNull();
  });
});

describe('a change that can’t be kept', () => {
  it('asks for a shorter value when sync storage can’t hold it', () => {
    expect(saveProblem(new TooLargeError(9000))).toBe(
      'This is too long to keep. Shorten a fixed value or template.',
    );
    expect(saveProblem(new Error('MAX_WRITE_OPERATIONS_PER_MINUTE'))).toBe(
      'Couldn’t keep this change. Try again in a minute.',
    );
  });
});

describe('Allow in Marfa when it can’t reach Marfa’s page', () => {
  it('asks the owner to sign in again when the sign-in has lapsed', () => {
    expect(allowProblem(new AskError(null, true))).toBe('Sign in again to allow this type.');
  });

  it('says to try again after any other failure', () => {
    for (const error of [new AskError(null, false), new Error('Extension context invalidated.')]) {
      expect(allowProblem(error)).toBe('Couldn’t allow this type. Try again in a minute.');
    }
  });
});

describe('a redraw while the owner types', () => {
  it('waits for any text field with focus, empty or not', () => {
    expect(holdsTyping('field:title', 'Hello')).toBe(true);
    expect(holdsTyping('field:title', '')).toBe(true);
    expect(holdsTyping(undefined, '')).toBe(true);
  });

  it('waits for the tags field only while it holds text not yet made a tag', () => {
    expect(holdsTyping('tags', 'readi')).toBe(true);
    expect(holdsTyping('tags', '')).toBe(false);
  });
});

describe('when Settings can’t read the types', () => {
  it('says what the owner can do', () => {
    expect(viewsNote('none', null)).toBe('Connect to your Marfa to choose how each item is saved.');
    expect(viewsNote('lapsed', null)).toBe('Sign in again to choose how each item is saved.');
    expect(
      viewsNote('connected', { kind: 'unreachable', origin: 'https://marfa.example' }),
    ).toMatch(/marfa\.example/);
  });
});
