import type { components } from '@withmarfa/client';
import { MOST_QUOTE, type Anchor, type Quote } from './anchor';
import { RefusedError, type Marfa } from './marfa';
import { follow } from './pages';
import type { HighlightChange } from './messages';
import { mapItem } from './mapping';
import { asSelection } from './page-read';
import { ProblemError } from './problems';
import {
  complete,
  create,
  noteFieldsOf,
  resolved,
  savedItem,
  type SaveContext,
  type SavedItem,
} from './save';
import { COLORS, isItemId, type Color, type Settings } from './settings';
import type { Values } from './sources';
import type { Catalog } from './types';

type Item = components['schemas']['Item'];

export const HIGHLIGHT_TYPE = 'core.highlight';

/** A highlight as the popup lists it and the page paints it. `anchor` is `null` when it has no quote to find. */
export interface Highlight {
  id: string;
  version: number;
  text: string;
  note: string;
  color: Color;
  anchor: Anchor | null;
  createdAt: string;
}

/** A highlight the owner made. `id` is made once for the gesture, so sending again can't make two. */
export interface NewHighlight {
  id: string;
  quote: Quote;
  /** The selection as Markdown. */
  text: string;
  color?: Color;
  note?: string;
}

type HighlightContext = Pick<SaveContext, 'settings' | 'catalog' | 'collections'>;

/** Marfa's largest page of a listing. */
const MOST_LISTED = 500;

function isColor(value: unknown): value is Color {
  return COLORS.includes(value as Color);
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function pageOfItem(item: Pick<Item, 'edges'>): string | null {
  return item.edges?.['excerpt-of']?.data[0]?.to_id ?? null;
}

function anchorOf(properties: Record<string, unknown>): Anchor | null {
  const exact = text(properties.exact);
  if (exact === '') return null;
  const anchor: Anchor = {
    exact,
    prefix: text(properties.prefix),
    suffix: text(properties.suffix),
  };
  const start = text(properties.start_location);
  if (properties.locator_type === 'offset' && /^\d{1,15}$/.test(start))
    anchor.start = Number(start);
  return anchor;
}

function noteFields(settings: Settings, catalog: Catalog): string[] {
  const type = catalog.get(HIGHLIGHT_TYPE);
  return type === undefined ? ['note'] : noteFieldsOf('highlight', settings.kinds.highlight, type);
}

function highlightOf(item: Item, notes: string[]): Highlight {
  const { properties } = item;
  const note = notes.map((field) => properties[field]).find((each) => typeof each === 'string');
  return {
    id: item.id,
    version: item.version,
    text: text(properties.text),
    note: text(note),
    color: isColor(properties.color) ? properties.color : 'yellow',
    anchor: anchorOf(properties),
    createdAt: item.created_at,
  };
}

/** In the page's order, where known, then oldest first. */
function inPageOrder(one: Highlight, other: Highlight): number {
  const at = (highlight: Highlight) => highlight.anchor?.start ?? Number.MAX_SAFE_INTEGER;
  return at(one) - at(other) || one.createdAt.localeCompare(other.createdAt);
}

/** Every highlight of the page in `state`, across as many pages of results as Marfa gives. */
async function listOf(marfa: Marfa, pageId: string, state: string): Promise<Item[]> {
  const rows = await follow(Infinity, (cursor) =>
    marfa.send((client) =>
      client.GET('/items', {
        params: {
          query: {
            type: HIGHLIGHT_TYPE,
            state,
            filter: `edge[excerpt-of] eq ${JSON.stringify(pageId)}`,
            limit: MOST_LISTED,
            ...(cursor === undefined ? {} : { cursor }),
          },
        },
      }),
    ),
  );
  return rows as Item[];
}

/** Marfa refused because the grant can't read highlights or their edge to the page, so there are none to see. */
function cantRead(error: unknown): boolean {
  return (
    error instanceof RefusedError &&
    error.status === 403 &&
    (error.code === 'type_not_permitted' || error.code === 'edge_type_not_permitted')
  );
}

/** The page's highlights out of the Bin, in the page's order. */
export async function listHighlights(
  marfa: Marfa,
  pageId: string,
  { settings, catalog }: Pick<HighlightContext, 'settings' | 'catalog'>,
): Promise<Highlight[]> {
  const notes = noteFields(settings, catalog);
  const items = await listOf(marfa, pageId, 'active,archived');
  return items.map((item) => highlightOf(item, notes)).sort(inPageOrder);
}

/** The values of a new highlight, beside the page's own. */
function highlightValues(made: NewHighlight, settings: Settings, page: Values): Values {
  const { exact, prefix, suffix, start, end } = made.quote;
  const values: Values = {
    ...page,
    your_selection: made.text,
    chosen_color: made.color ?? settings.highlights.defaultColor,
    anchor_exact: exact,
    anchor_prefix: prefix,
    anchor_suffix: suffix,
    anchor_locator: 'offset',
    anchor_start: String(start),
    anchor_end: String(end),
  };
  const note = made.note?.trim() ?? '';
  if (note === '') delete values.your_note;
  else values.your_note = note;
  return values;
}

/** A content script's new highlight, checked, or `null` when it isn't one. */
export function readNewHighlight(value: unknown): NewHighlight | null {
  const read = (value ?? {}) as Partial<Record<keyof NewHighlight, unknown>>;
  const selection = asSelection({ quote: read.quote, text: read.text });
  if (typeof read.id !== 'string' || !isItemId(read.id) || selection.quote === null) return null;
  const { quote, text } = selection;
  if (quote.exact.length > MOST_QUOTE) return null;
  if (read.color !== undefined && !isColor(read.color)) return null;
  if (read.note !== undefined && typeof read.note !== 'string') return null;
  const made: NewHighlight = { id: read.id, quote, text };
  if (read.color !== undefined) made.color = read.color;
  if (read.note !== undefined) made.note = read.note;
  return made;
}

/** A content script's change to a highlight, checked, or `null` when it isn't one. */
export function readHighlightChange(value: unknown): HighlightChange | null {
  const read = (value ?? {}) as { field?: unknown; color?: unknown; note?: unknown };
  if (read.field === 'color' && isColor(read.color)) return { field: 'color', color: read.color };
  if (read.field === 'note' && typeof read.note === 'string')
    return { field: 'note', note: read.note };
  return null;
}

/** Refused: the item isn't a highlight of a page the request may change. */
export class NotThisPageError extends Error {
  constructor() {
    super('Not a highlight of this page.');
    this.name = 'NotThisPageError';
  }
}

function ofPages(item: Item, pageIds: string[]): boolean {
  return item.type === HIGHLIGHT_TYPE && pageIds.includes(pageOfItem(item) ?? '');
}

/**
 * Makes a highlight of the saved page, tied to it by `excerpt-of`, with the Highlight kind's mapping. Its tier is the
 * page's under Same as Page. When the ID is already taken, the item it names answers only if it is a highlight of
 * this page, as sending again after a lost answer gives.
 */
export async function addHighlight(
  marfa: Marfa,
  page: Pick<SavedItem, 'id' | 'tier'>,
  made: NewHighlight,
  pageValues: Values,
  context: HighlightContext,
): Promise<Highlight> {
  const { settings } = context;
  if (!settings.kinds.highlight.enabled) throw new ProblemError({ kind: 'highlights-off' });
  const { type, settings: kind } = resolved('highlight', context);
  const values = highlightValues(made, settings, pageValues);
  const { item: body } = complete(
    mapItem({ kind: 'highlight', settings: kind, type, values, pageTier: page.tier }),
    type,
  );
  body.edges = { ...body.edges, 'excerpt-of': [page.id] };
  const { item, acknowledged } = await create(marfa, made.id, body);
  const notes = noteFields(settings, context.catalog);
  if (!acknowledged) return highlightOf(item, notes);
  const held = await readItem(marfa, made.id, 'any');
  if (!ofPages(held, [page.id])) throw new NotThisPageError();
  return highlightOf(held, notes);
}

async function readItem(marfa: Marfa, id: string, state?: string): Promise<Item> {
  const { item } = await marfa.send((client) =>
    client.GET('/items/{id}', {
      params: { path: { id }, query: state === undefined ? {} : { state } },
    }),
  );
  return item;
}

/** The highlight's version and type, read out of the Bin, refused unless Marfa holds it as one of the pages' own. */
export async function highlightOfPages(
  marfa: Marfa,
  id: string,
  pageIds: string[],
): Promise<{ version: number; type: string }> {
  const item = await readItem(marfa, id);
  if (!ofPages(item, pageIds)) throw new NotThisPageError();
  return { version: item.version, type: item.type };
}

/** Moves one highlight to the Bin. One item in the request, so nothing else goes with it. */
export async function deleteHighlight(marfa: Marfa, id: string): Promise<void> {
  await marfa.send((client) => client.POST('/items/trash-named', { body: { items: [{ id }] } }));
}

/** An active highlight of the page at the same quote and place, which a highlight sent again after a lost answer finds. */
export async function sameHighlight(
  marfa: Marfa,
  pageId: string,
  quote: Pick<Quote, 'exact' | 'start'>,
): Promise<string | null> {
  const listed = await listOf(marfa, pageId, 'active').catch((error: unknown) => {
    if (cantRead(error)) return [];
    throw error;
  });
  const found = listed.find((item) => {
    const anchor = anchorOf(item.properties);
    return anchor?.exact === quote.exact && anchor.start === quote.start;
  });
  return found?.id ?? null;
}

/** What went to the Bin with a page, of what the sign-in can read. */
export interface Taken {
  highlights: number;
  others: number;
}

const NOTHING: Taken = { highlights: 0, others: 0 };

function takenWith({ items, count }: components['schemas']['TrashPreview']): Taken {
  const [page] = items;
  // A cut list can't say how many are highlights, so they count with the rest.
  if (page?.truncated === true) return { highlights: 0, others: count - 1 };
  const takes = page?.takes ?? [];
  const highlights = takes.filter((item) => item.type === HIGHLIGHT_TYPE).length;
  return { highlights, others: takes.length - highlights };
}

function refusedAs(error: unknown, status: number, code: string): error is RefusedError {
  return error instanceof RefusedError && error.status === status && error.code === code;
}

function inBinAlready(error: unknown): boolean {
  if (!refusedAs(error, 404, 'item_not_found')) return false;
  const body = error.body as { error?: { details?: { trashed?: unknown } } };
  return body.error?.details?.trashed === true;
}

/**
 * Moves the page to the Bin, and Marfa takes what belongs to it. The trash's answer names nothing, so the count is the
 * preview's, and its `digest` has Marfa refuse the trash if what it would take has changed since, when it is previewed
 * once more. A page in the Bin already, as after an answer that was lost, is done.
 */
export async function binPage(marfa: Marfa, id: string): Promise<Taken> {
  for (let again = true; ; again = false) {
    try {
      const preview = await marfa.send((client) =>
        client.POST('/items/trash-preview', { body: { ids: [id] } }),
      );
      await marfa.send((client) =>
        client.POST('/items/trash', { body: { ids: [id], digest: preview.digest } }),
      );
      return takenWith(preview);
    } catch (error) {
      if (inBinAlready(error)) return NOTHING;
      if (!again || !refusedAs(error, 409, 'trash_plan_changed')) throw error;
    }
  }
}

/**
 * Restores the page, and Marfa brings back what went to the Bin with it. A page out of the Bin already, as after an
 * answer that was lost, is done.
 */
export async function restorePage(marfa: Marfa, id: string): Promise<SavedItem> {
  try {
    const answer = await marfa.send((client) =>
      client.POST('/items/{id}/restore', { params: { path: { id } } }),
    );
    if ('item' in answer) return savedItem(answer.item);
  } catch (error) {
    if (!refusedAs(error, 400, 'invalid_transition')) throw error;
  }
  return savedItem(await readItem(marfa, id, 'any'));
}
