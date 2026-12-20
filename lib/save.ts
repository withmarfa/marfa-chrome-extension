import type { components } from '@withmarfa/client';
import { settingsFor } from './edit';
import { imageBytes, type ImageDeps } from './image';
import { lookUp, type Features, type Found } from './lookup';
import type { Marfa } from './marfa';
import {
  fieldRows,
  mapItem,
  resolveKind,
  type Fallback,
  type ItemDraft,
  type Mapped,
} from './mapping';
import { pageValues } from './page-read';
import type { PageValues } from './page-values';
import { ProblemError } from './problems';
import type { Settings, Tier } from './settings';
import type { Kind, Values } from './sources';
import type { Catalog, ResolvedType } from './types';
import { uuidv7 } from './uuid';

type Item = components['schemas']['Item'];

/** An item as the popup and the menu need it after a write. */
export interface SavedItem {
  id: string;
  version: number;
  type: string;
  state: Item['state'];
  tier: Tier;
}

/** A saved page as the popup shows it. */
export interface SavedPage extends SavedItem {
  note: string;
  collection: string | null;
  tags: string[];
  articleText: boolean;
  savedAt: string;
}

/** What the popup holds before Save. `id` is the draft's own, so Try Again can't save the page twice. */
export interface PageDraft {
  id: string;
  note: string;
  tier: Tier;
  collection: string | null;
  tags: string[];
  articleText: boolean;
}

export interface SaveContext {
  settings: Settings;
  catalog: Catalog;
  /** The collections named in settings that this Marfa holds. */
  collections: ReadonlySet<string>;
  typesUsed: string[];
  features: Features;
}

export type PageSaved =
  | {
      existing: false;
      page: SavedPage;
      kind: 'page' | 'article';
      fallback?: Fallback;
      skipped: string[];
    }
  /** Saved elsewhere since the popup looked: nothing new was made. */
  | { existing: true; page: SavedPage };

function savedItem(item: Item): SavedItem {
  return {
    id: item.id,
    version: item.version,
    type: item.type,
    state: item.state,
    tier: item.tier ?? 'library',
  };
}

/**
 * Creates the item in one request, its tags and collection edge included, so no part of it can be missing. The ID
 * is the caller's: Marfa answers an ID it already holds with that item, so sending again after a lost answer is safe.
 */
async function create(marfa: Marfa, id: string, draft: ItemDraft): Promise<Item> {
  const { item } = await marfa.send((client) => client.POST('/items', { body: { id, ...draft } }));
  return item;
}

function resolved(kind: Kind, context: Pick<SaveContext, 'settings' | 'catalog' | 'collections'>) {
  const found = resolveKind(
    kind,
    context.settings.kinds[kind],
    context.catalog,
    context.collections,
  );
  if (found.type === null) throw new ProblemError({ kind: 'no-type' });
  return { ...found, type: found.type };
}

/** Stops before sending an item Marfa would refuse for an empty required field. */
function complete(mapped: Mapped, type: ResolvedType): Mapped {
  const [name] = mapped.missing;
  if (name === undefined) return mapped;
  throw new ProblemError({ kind: 'missing-field', field: type.fields.get(name)?.label ?? name });
}

/** Seam for highlights: runs after a page is first saved, as a selection made before the popup opened becomes one. */
export const afterPageSaved: (page: SavedPage, values: Values) => Promise<void> = () =>
  Promise.resolve();

/** Seam for highlights: the other items that go to the Bin with a page, and come back with Undo. */
export const binnedWith: (page: { id: string }) => Promise<string[]> = () => Promise.resolve([]);

function noteOf(properties: Record<string, unknown>, fields: string[]): string {
  const value = fields.map((field) => properties[field]).find((each) => typeof each === 'string');
  return typeof value === 'string' ? value : '';
}

/** Reads a saved page, in any state, as the popup fills itself from it. */
export async function readSaved(
  marfa: Marfa,
  id: string,
  settings: Settings,
  catalog: Catalog,
): Promise<SavedPage> {
  const { item, metadata } = await marfa.send((client) =>
    client.GET('/items/{id}', { params: { path: { id }, query: { state: 'any' } } }),
  );
  const article = settings.kinds.article.type;
  const type = catalog.get(item.type);
  const { kind, settings: settingsOf } = settingsFor(settings.kinds, catalog, item.type);
  const noteFields =
    type === undefined
      ? ['notes']
      : fieldRows(kind, settingsOf, type)
          .filter(
            (row) => row.source !== null && 'from' in row.source && row.source.from === 'your_note',
          )
          .map((row) => row.field);
  const body = item.properties.body;
  return {
    ...savedItem(item),
    note: noteOf(item.properties, noteFields),
    collection: item.edges?.['in-collection']?.data[0]?.to_id ?? null,
    tags: metadata.tags,
    articleText:
      item.type === article &&
      (article !== settings.kinds.page.type || (typeof body === 'string' && body !== '')),
    savedAt: item.created_at,
  };
}

/** Whether the page is saved, by both of its addresses and every type pages were saved as. */
export function findPage(
  marfa: Marfa,
  page: Pick<PageValues, 'address' | 'canonical'>,
  context: Pick<SaveContext, 'settings' | 'typesUsed' | 'features'>,
): Promise<Found> {
  return lookUp(marfa, page, context.settings.kinds, context.typesUsed, context.features);
}

/**
 * Saves the page from the popup's draft. A page saved elsewhere since the popup looked is answered as it is, not
 * saved again; a page only in the Bin is saved as a new item.
 */
export async function savePage(
  marfa: Marfa,
  page: PageValues,
  draft: PageDraft,
  context: SaveContext,
): Promise<PageSaved> {
  const found = await findPage(marfa, page, context);
  if (found.state === 'saved') {
    return {
      existing: true,
      page: await readSaved(marfa, found.item.id, context.settings, context.catalog),
    };
  }
  const values = pageValues(page, draft.note);
  const kind = draft.articleText && values.article_text !== undefined ? 'article' : 'page';
  const { type, settings, fallback } = resolved(kind, context);
  const { item: body, skipped } = complete(
    mapItem({
      kind,
      settings,
      type,
      values,
      placement: { tier: draft.tier, collection: draft.collection, tags: draft.tags },
    }),
    type,
  );
  const item = await create(marfa, draft.id, body);
  const saved: SavedPage = {
    ...savedItem(item),
    note: draft.note.trim(),
    collection: draft.collection,
    tags: body.tags ?? [],
    articleText: kind === 'article',
    savedAt: item.created_at,
  };
  await afterPageSaved(saved, values);
  const answer: PageSaved = { existing: false, page: saved, kind, skipped };
  if (fallback !== undefined) answer.fallback = fallback;
  return answer;
}

/** The page a link or an image is saved from, as Chrome gives it to the menu. */
export interface FromPage {
  address: string;
  title: string | null;
}

function fromPageValues(page: FromPage): Values {
  const values: Values = { page_address: page.address };
  if (page.title) values.page_title = page.title;
  return values;
}

async function saveKind(
  marfa: Marfa,
  kind: 'link' | 'image',
  values: Values,
  context: Pick<SaveContext, 'settings' | 'catalog' | 'collections'>,
  id: string,
): Promise<SavedItem> {
  const { type, settings } = resolved(kind, context);
  const { item } = complete(mapItem({ kind, settings, type, values }), type);
  return savedItem(await create(marfa, id, item));
}

export interface LinkTarget {
  address: string;
  text: string | null;
}

export function saveLink(
  marfa: Marfa,
  link: LinkTarget,
  page: FromPage,
  context: Pick<SaveContext, 'settings' | 'catalog' | 'collections'>,
  id = uuidv7(),
): Promise<SavedItem> {
  const values: Values = { ...fromPageValues(page), link_address: link.address };
  if (link.text?.trim()) values.link_text = link.text.trim();
  return saveKind(marfa, 'link', values, context, id);
}

export interface ImageTarget {
  address: string;
  alt: string | null;
}

function fileName(address: string): string | null {
  if (!/^https?:/i.test(address)) return null;
  const name = new URL(address).pathname.split('/').filter(Boolean).at(-1);
  if (name === undefined) return null;
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

async function dimensions(blob: Blob): Promise<{ width: number; height: number } | null> {
  if (typeof createImageBitmap !== 'function') return null;
  try {
    const bitmap = await createImageBitmap(blob);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return null;
  }
}

/** Uploads the image's bytes, then makes its item naming them, titled by its alt text or else its file name. */
export async function saveImage(
  marfa: Marfa,
  image: ImageTarget,
  page: FromPage,
  context: Pick<SaveContext, 'settings' | 'catalog' | 'collections'>,
  deps: ImageDeps,
  id = uuidv7(),
): Promise<SavedItem> {
  const blob = await imageBytes(image.address, deps);
  const uploaded = await marfa.send((client) => client.POST('/blobs', { body: blob }));
  const values: Values = {
    ...fromPageValues(page),
    image_file: uploaded.hash,
    image_mime_type: uploaded.mime_type,
    image_size: uploaded.size_bytes,
  };
  if (/^https?:/i.test(image.address)) values.image_address = image.address;
  const title = image.alt?.trim() || fileName(image.address);
  if (title) values.image_alt_text = title;
  const size = await dimensions(blob);
  if (size !== null) {
    values.image_width = size.width;
    values.image_height = size.height;
  }
  return saveKind(marfa, 'image', values, context, id);
}

/** Marfa's limit on the items one `trash-named` request moves. */
const MOST_TRASHED = 20;

/** Moves the page to the Bin, with whatever goes with it, and answers every item moved, for Undo. */
export async function binPage(marfa: Marfa, id: string): Promise<{ ids: string[] }> {
  const ids = [id, ...(await binnedWith({ id }))];
  for (let at = 0; at < ids.length; at += MOST_TRASHED) {
    const items = ids.slice(at, at + MOST_TRASHED).map((each) => ({ id: each }));
    await marfa.send((client) => client.POST('/items/trash-named', { body: { items } }));
  }
  return { ids };
}

/** Undo of Move to Bin: each item comes back alone, the page first. */
export async function restoreItems(marfa: Marfa, ids: string[]): Promise<SavedItem[]> {
  const restored: SavedItem[] = [];
  for (const id of ids) {
    const answer = await marfa.send((client) =>
      client.POST('/items/{id}/restore', { params: { path: { id } } }),
    );
    if ('item' in answer) restored.push(savedItem(answer.item));
  }
  return restored;
}
