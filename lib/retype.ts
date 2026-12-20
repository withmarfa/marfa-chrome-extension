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
  /** The text fields to put back as they were, for Undo, instead of the page's text. */
  text?: Record<string, unknown>;
}

/** The part of `PATCH /items/{id}` that moves the item to the other type. */
export interface RetypeBody {
  type: string;
  retype: true;
  properties: Record<string, unknown>;
  clear_properties?: string[];
}

const TEXT_VALUES: readonly ValueId[] = ['article_text', 'word_count'];

function isTextSource(source: unknown): boolean {
  return (
    source !== null &&
    typeof source === 'object' &&
    'from' in source &&
    TEXT_VALUES.includes((source as { from: ValueId }).from)
  );
}

/** The fields an article type takes its text and word count into, by the Article kind's mapping. */
function textFields(kinds: RetypeInput['kinds'], catalog: Catalog, item: StoredItem): string[] {
  const type = catalog.get(item.type);
  if (type === undefined) {
    return Object.keys(item.properties).filter((name) =>
      isTextSource({ from: defaultValue('article', name) }),
    );
  }
  const settings =
    item.type === kinds.article.type
      ? kinds.article
      : withType('article', kinds.article, catalog, item.type);
  return fieldRows('article', settings, type)
    .filter((row) => isTextSource(row.source))
    .map((row) => row.field);
}

function empty(value: unknown): boolean {
  return value === undefined || value === null || value === '';
}

/**
 * Turns Article text on or off for a saved page as a change of type, never a second item. The page's text goes in
 * or comes out; any other field is filled only where the item has nothing, so a title or note the owner changed in
 * Marfa stays. Tier, collection and tags stay the item's.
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
  if (to === 'page') {
    for (const name of textFields(kinds, catalog, item)) {
      if (!empty(item.properties[name])) removed[name] = item.properties[name];
    }
  }
  const kept = Object.fromEntries(
    Object.entries(item.properties).filter(([name]) => !(name in removed)),
  );
  const mapped = mapItem({ kind: to, settings: resolved.settings, type: destination, values }).item
    .properties;
  const properties: Record<string, unknown> = {};
  if (to === 'article') {
    const text =
      input.text ??
      Object.fromEntries(
        textFields(kinds, catalog, { type: destination.id, properties: mapped })
          .filter((name) => !empty(mapped[name]))
          .map((name) => [name, mapped[name]]),
      );
    if (Object.keys(text).length === 0) throw new ProblemError({ kind: 'no-article' });
    Object.assign(properties, text);
  }
  for (const [name, value] of Object.entries(mapped)) {
    if (!Object.hasOwn(properties, name) && empty(kept[name])) properties[name] = value;
  }
  for (const field of destination.fields.values()) {
    if (field.required && empty(properties[field.name]) && empty(kept[field.name])) {
      throw new ProblemError({ kind: 'missing-field', field: field.label });
    }
  }
  const body: RetypeBody = { type: destination.id, retype: true, properties };
  const cleared = Object.keys(removed);
  if (cleared.length > 0) body.clear_properties = cleared;
  return { body, removed };
}
