import { fieldRows, mapItem, resolveKind, withType } from './mapping';
import { ProblemError } from './problems';
import type { KindSettings } from './settings';
import { defaultValue, type ValueId, type Values } from './sources';
import type { Catalog } from './types';

export type PageKind = 'page' | 'article';

export interface StoredItem {
  type: string;
  properties: Record<string, unknown>;
}

export interface RetypeInput {
  /** `article` turns Article text on, `page` turns it off. */
  to: PageKind;
  kinds: Record<PageKind, KindSettings>;
  catalog: Catalog;
  item: StoredItem;
  values: Values;
  /** The text fields to put back as they were, for Undo, instead of the page's text or of clearing it. */
  text?: Record<string, unknown>;
}

/** The part of `PATCH /items/{id}` that moves the item to the other type. */
export interface RetypeBody {
  type: string;
  retype: true;
  properties: Record<string, unknown>;
  clear_properties?: string[];
}

function sourceOf(source: unknown): ValueId | null {
  return source !== null && typeof source === 'object' && 'from' in source
    ? (source as { from: ValueId }).from
    : null;
}

function isTextSource(source: unknown): boolean {
  const from = sourceOf(source);
  return from === 'article_text' || from === 'word_count';
}

/** The Article kind's settings for an item of `type`. */
function articleSettings(
  kinds: RetypeInput['kinds'],
  catalog: Catalog,
  type: string,
): KindSettings {
  return type === kinds.article.type
    ? kinds.article
    : withType('article', kinds.article, catalog, type);
}

/** The fields an article type takes its text and word count into, by the Article kind's mapping. */
function textFields(kinds: RetypeInput['kinds'], catalog: Catalog, item: StoredItem): string[] {
  const type = catalog.get(item.type);
  if (type === undefined) {
    return Object.keys(item.properties).filter((name) =>
      isTextSource({ from: defaultValue('article', name) }),
    );
  }
  return fieldRows('article', articleSettings(kinds, catalog, item.type), type)
    .filter((row) => isTextSource(row.source))
    .map((row) => row.field);
}

function empty(value: unknown): boolean {
  return value === undefined || value === null || value === '';
}

function sameText(a: unknown, b: unknown): boolean {
  const normal = (value: unknown) =>
    typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : value;
  return normal(a) === normal(b);
}

/**
 * Whether the item's text is still the article text the extension adds, as the page reads now: only then is it the
 * extension's to take away. Text the owner wrote, or a page that no longer reads, keeps it.
 */
function textIsTheArticle(input: RetypeInput): boolean {
  const { kinds, catalog, item, values } = input;
  const type = catalog.get(item.type);
  if (type === undefined) return false;
  const settings = articleSettings(kinds, catalog, item.type);
  const mapped = mapItem({ kind: 'article', settings, type, values }).item.properties;
  return fieldRows('article', settings, type)
    .filter((row) => sourceOf(row.source) === 'article_text' && !empty(item.properties[row.field]))
    .every((row) => sameText(item.properties[row.field], mapped[row.field]));
}

/**
 * Turns Article text on or off for a saved page as a change of type, never a second item. Turning it on puts the
 * page's text in, and answers any other text it replaced; turning it off takes the text out only while it is still
 * the page's article text, and otherwise leaves it. `removed` is what Undo sends back as `text`. Any other field is
 * filled only where the item has nothing, so a title or note the owner changed in Marfa stays. Tier, collection and
 * tags stay the item's.
 */
export function retypeBody(input: RetypeInput): {
  body: RetypeBody;
  removed: Record<string, unknown>;
} {
  const { to, kinds, catalog, item, values } = input;
  const resolved = resolveKind(to, kinds[to], catalog, new Set());
  if (resolved.type === null) throw new ProblemError({ kind: 'no-type' });
  const destination = resolved.type;
  const removed: Record<string, unknown> = {};
  const cleared: string[] = [];
  const properties: Record<string, unknown> = {};
  const mapped = mapItem({ kind: to, settings: resolved.settings, type: destination, values }).item
    .properties;
  if (to === 'page') {
    const restore = input.text ?? {};
    const ours = textIsTheArticle(input);
    for (const name of textFields(kinds, catalog, item)) {
      const value = item.properties[name];
      if (Object.hasOwn(restore, name)) {
        if (!empty(value) && !sameText(value, restore[name])) removed[name] = value;
      } else if (!empty(value) && (ours || !destination.fields.has(name))) {
        removed[name] = value;
        cleared.push(name);
      }
    }
    Object.assign(properties, restore);
  } else {
    const text =
      input.text ??
      Object.fromEntries(
        textFields(kinds, catalog, { type: destination.id, properties: mapped })
          .filter((name) => !empty(mapped[name]))
          .map((name) => [name, mapped[name]]),
      );
    if (Object.keys(text).length === 0) throw new ProblemError({ kind: 'no-article' });
    for (const [name, value] of Object.entries(text)) {
      const before = item.properties[name];
      if (!empty(before) && !sameText(before, value)) removed[name] = before;
    }
    Object.assign(properties, text);
  }
  const kept = Object.fromEntries(
    Object.entries(item.properties).filter(([name]) => !cleared.includes(name)),
  );
  for (const [name, value] of Object.entries(mapped)) {
    if (!Object.hasOwn(properties, name) && empty(kept[name])) properties[name] = value;
  }
  for (const field of destination.fields.values()) {
    if (field.required && empty(properties[field.name]) && empty(kept[field.name])) {
      throw new ProblemError({ kind: 'missing-field', field: field.label });
    }
  }
  const body: RetypeBody = { type: destination.id, retype: true, properties };
  if (cleared.length > 0) body.clear_properties = cleared;
  return { body, removed };
}
