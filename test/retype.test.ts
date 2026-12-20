import type { components } from '@withmarfa/client';
import { describe, expect, it } from 'vitest';
import { ProblemError } from '../lib/problems';
import { retypeBody } from '../lib/retype';
import { defaultKind, type KindSettings } from '../lib/settings';
import type { Values } from '../lib/sources';
import { typeCatalog } from '../lib/types';
import { SHIPPED } from './fixtures/types';

function ownType(
  id: string,
  fields: components['schemas']['ListedType']['fields'],
): components['schemas']['ListedType'] {
  return {
    id,
    label: id,
    fields,
    version: 1,
    provenance: { origin: 'registered', plugin: null, created_by: null },
    own_roles: [],
    revision: 'r1',
    creatable: true,
  };
}

const catalog = typeCatalog([
  ...SHIPPED,
  ownType('acme.clipping', {
    url: { type: 'url' },
    title: { type: 'string' },
    summary: { type: 'string', required: true },
    notes: { type: 'string' },
  }),
  ownType('acme.longread', {
    url: { type: 'url' },
    title: { type: 'string' },
    body: { type: 'string' },
    word_count: { type: 'integer' },
  }),
]);

function kinds(change: Partial<Record<'page' | 'article', Partial<KindSettings>>> = {}) {
  return {
    page: { ...defaultKind('page'), ...change.page },
    article: { ...defaultKind('article'), ...change.article },
  };
}

const VALUES: Values = {
  page_address: 'https://example.com/story',
  page_title: 'The page’s title',
  page_author: 'Ada Lovelace',
  article_text: 'Once upon a time.',
  word_count: 4,
};

const BOOKMARK = {
  type: 'core.bookmark',
  properties: {
    url: 'https://example.com/story',
    title: 'The owner’s title',
    notes: 'Read on the train',
  },
};

const ARTICLE = {
  type: 'core.media.article',
  properties: { ...BOOKMARK.properties, body: 'Once upon a time.', word_count: 4 },
};

describe('retypeBody', () => {
  it('turns a Bookmark into an Article with its text, filling only fields it lacks', () => {
    expect(
      retypeBody({
        to: 'article',
        kinds: kinds(),
        catalog,
        item: BOOKMARK,
        values: VALUES,
        ownText: false,
      }),
    ).toEqual({
      body: {
        type: 'core.media.article',
        retype: true,
        properties: { body: 'Once upon a time.', word_count: 4, author: 'Ada Lovelace' },
      },
      removed: {},
    });
  });

  it('turns an Article into a Bookmark, clearing exactly its own text and keeping the rest', () => {
    expect(
      retypeBody({
        to: 'page',
        kinds: kinds(),
        catalog,
        item: ARTICLE,
        values: VALUES,
        ownText: true,
      }),
    ).toEqual({
      body: {
        type: 'core.bookmark',
        retype: true,
        properties: { author: 'Ada Lovelace' },
        clear_properties: ['body', 'word_count'],
      },
      removed: { body: 'Once upon a time.', word_count: 4 },
    });
  });

  it('puts back the text it removed, for Undo', () => {
    const removed = { body: 'The text as it was.', word_count: 5 };
    const { body } = retypeBody({
      to: 'article',
      kinds: kinds(),
      catalog,
      item: { ...BOOKMARK, properties: { ...BOOKMARK.properties, author: 'Ada Lovelace' } },
      values: {},
      text: removed,
      ownText: false,
    });
    expect(body.properties).toEqual(removed);
  });

  it('replaces text the extension wrote without answering it as replaced', () => {
    const { body, removed } = retypeBody({
      to: 'article',
      kinds: kinds(),
      catalog,
      item: { ...ARTICLE, properties: { ...ARTICLE.properties, author: 'Someone' } },
      values: { ...VALUES, article_text: 'Newer text.', word_count: 2 },
      ownText: true,
    });
    expect(body.properties).toEqual({ body: 'Newer text.', word_count: 2 });
    expect(removed).toEqual({});
  });

  it('moves an owner’s type to the current type and back, filling a required field from its mapping', () => {
    const owned = kinds({
      page: { type: 'acme.clipping', fields: { summary: { fixed: 'Clipped' } } },
    });
    const clipping = {
      type: 'acme.clipping',
      properties: { url: 'https://example.com/story', title: 'Mine', summary: 'Kept', notes: 'n' },
    };
    expect(
      retypeBody({
        to: 'article',
        kinds: owned,
        catalog,
        item: clipping,
        values: VALUES,
        ownText: false,
      }).body,
    ).toEqual({
      type: 'core.media.article',
      retype: true,
      properties: { body: 'Once upon a time.', word_count: 4, author: 'Ada Lovelace' },
    });
    expect(
      retypeBody({ to: 'page', kinds: owned, catalog, item: ARTICLE, values: {}, ownText: true })
        .body,
    ).toEqual({
      type: 'acme.clipping',
      retype: true,
      properties: { summary: 'Clipped' },
      clear_properties: ['body', 'word_count'],
    });
  });

  it('refuses before sending when a required field would stay empty', () => {
    const owned = kinds({ page: { type: 'acme.clipping' } });
    const attempt = () =>
      retypeBody({ to: 'page', kinds: owned, catalog, item: ARTICLE, values: {}, ownText: true });
    expect(attempt).toThrow(ProblemError);
    expect(attempt).toThrow(
      expect.objectContaining({ problem: { kind: 'missing-field', field: 'Summary' } }),
    );
  });

  it('clears the text of a type used before, and retypes to the current Page type', () => {
    const longread = {
      type: 'acme.longread',
      properties: { url: 'https://example.com/story', title: 'Mine', body: 'Text', word_count: 1 },
    };
    const values = { article_text: 'Text', word_count: 1 };
    expect(
      retypeBody({ to: 'page', kinds: kinds(), catalog, item: longread, values, ownText: true }),
    ).toEqual({
      body: {
        type: 'core.bookmark',
        retype: true,
        properties: {},
        clear_properties: ['body', 'word_count'],
      },
      removed: { body: 'Text', word_count: 1 },
    });
  });

  it.each([
    ['the page reads differently now', { ...VALUES, article_text: 'An updated story.' }],
    ['the page can’t be read', {}],
  ])('clears its own text when %s', (_, values) => {
    const off = retypeBody({
      to: 'page',
      kinds: kinds(),
      catalog,
      item: ARTICLE,
      values,
      ownText: true,
    });
    expect(off.body.clear_properties).toEqual(['body', 'word_count']);
    expect(off.removed).toEqual({ body: 'Once upon a time.', word_count: 4 });
  });

  describe('a body the owner wrote', () => {
    const OWNED = {
      type: 'core.bookmark',
      properties: { ...BOOKMARK.properties, body: 'My own summary.' },
    };

    it('is answered as replaced when the text goes on, and comes back with Undo', () => {
      const on = retypeBody({
        to: 'article',
        kinds: kinds(),
        catalog,
        item: OWNED,
        values: VALUES,
        ownText: false,
      });
      expect(on.body.properties).toMatchObject({ body: 'Once upon a time.', word_count: 4 });
      expect(on.removed).toEqual({ body: 'My own summary.' });

      const article = {
        type: on.body.type,
        properties: { ...OWNED.properties, ...on.body.properties },
      };
      const undo = retypeBody({
        to: 'page',
        kinds: kinds(),
        catalog,
        item: article,
        values: VALUES,
        text: on.removed,
        ownText: true,
      });
      expect(undo.body).toEqual({
        type: 'core.bookmark',
        retype: true,
        properties: { body: 'My own summary.' },
        clear_properties: ['word_count'],
      });
      expect(undo.removed).toEqual({ body: 'Once upon a time.', word_count: 4 });
    });

    it('stays when the text goes off, since the extension didn’t write it', () => {
      const article = {
        type: 'core.media.article',
        properties: { ...OWNED.properties, word_count: 3 },
      };
      const off = retypeBody({
        to: 'page',
        kinds: kinds(),
        catalog,
        item: article,
        values: VALUES,
        ownText: false,
      });
      expect(off.body).toEqual({
        type: 'core.bookmark',
        retype: true,
        properties: { author: 'Ada Lovelace' },
        clear_properties: ['word_count'],
      });
      expect(off.removed).toEqual({ word_count: 3 });
    });

    it('stays when it is the article text the page reads now, if the extension didn’t write it', () => {
      const off = retypeBody({
        to: 'page',
        kinds: kinds(),
        catalog,
        item: ARTICLE,
        values: VALUES,
        ownText: false,
      });
      expect(off.body.clear_properties).toEqual(['word_count']);
      expect(off.removed).toEqual({ word_count: 4 });
    });

    it('is not answered as replaced when it already is the article text', () => {
      const same = { ...OWNED, properties: { ...OWNED.properties, body: 'Once upon a time.' } };
      expect(
        retypeBody({
          to: 'article',
          kinds: kinds(),
          catalog,
          item: same,
          values: VALUES,
          ownText: false,
        }).removed,
      ).toEqual({});
    });
  });

  it('refuses to turn the text on when the page has none', () => {
    expect(() =>
      retypeBody({
        to: 'article',
        kinds: kinds(),
        catalog,
        item: BOOKMARK,
        values: {},
        ownText: false,
      }),
    ).toThrow(expect.objectContaining({ problem: { kind: 'no-article' } }));
  });
});
