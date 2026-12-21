import type { components } from '@withmarfa/client';
import { settingsFor, type Change, type Editor } from './edit';
import { imageBytes, type ImageDeps } from './image';
import { lookUp, type Found, type LookupMemory } from './lookup';
import { RefusedError, type Marfa } from './marfa';
import { draftDefaults, mergeChanges, ownerSet } from './merge';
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
import { ProblemError, type Problem } from './problems';
import { articleTextOf } from './retype';
import { cleanTags, type KindSettings, type Settings, type Tier } from './settings';
import type { Kind, Values } from './sources';
import type { Catalog, ResolvedType } from './types';
import { uuidv7 } from './uuid';
import type { WrittenText } from './written';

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

/**
 * What the popup holds before Save. `id` is the draft's own, so Try Again can't save the page twice, and `highlight`
 * the ID the page's selection is saved with, so it can't make two highlights.
 */
export interface PageDraft {
  id: string;
  highlight: string;
  note: string;
  tier: Tier;
  collection: string | null;
  tags: string[];
  articleText: boolean;
}

export interface SaveContext extends LookupMemory {
  settings: Settings;
  catalog: Catalog;
  /** The collections named in settings that this Marfa holds. */
  collections: ReadonlySet<string>;
  typesUsed: string[];
  written: WrittenText;
  /**
   * Runs once the page is saved, also when it was saved already, as the selection becomes a highlight. It runs again
   * when a save finishes after a lost answer, so it must be safe to repeat.
   */
  afterSaved?: AfterSaved;
}

export type AfterSaved = (page: SavedPage, values: PageValues, draft: PageDraft) => Promise<void>;

/** The page is saved, but what runs after it failed, for this reason when one is known. */
interface AfterSaveFailed {
  afterSaveFailed?: Problem | null;
}

export type PageSaved =
  | ({
      existing: false;
      page: SavedPage;
      kind: 'page' | 'article';
      fallback?: Fallback;
      skipped: string[];
    } & AfterSaveFailed)
  /**
   * Nothing new was made: the page was saved elsewhere since the popup looked, and `added` when the draft added to
   * it; or this save's own item, made by an attempt whose answer was lost, is in the Bin (`page.state` is
   * `trashed`), which Restore brings back.
   */
  | ({ existing: true; page: SavedPage; added?: true } & AfterSaveFailed);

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
 * is the caller's: Marfa answers an ID it already made with that item as it stands, in any state, marked
 * `acknowledged`, so sending again after a lost answer is safe.
 */
export async function create(
  marfa: Marfa,
  id: string,
  draft: ItemDraft,
): Promise<{ item: Item; acknowledged: boolean }> {
  const { item, acknowledged } = await marfa.send((client) =>
    client.POST('/items', { body: { id, ...draft } }),
  );
  return { item, acknowledged: acknowledged === true };
}

export function resolved(
  kind: Kind,
  context: Pick<SaveContext, 'settings' | 'catalog' | 'collections'>,
) {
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
export function complete(mapped: Mapped, type: ResolvedType): Mapped {
  const [name] = mapped.missing;
  if (name === undefined) return mapped;
  throw new ProblemError({ kind: 'missing-field', field: type.fields.get(name)?.label ?? name });
}

/** The fields a kind fills from the owner's note. */
export function noteFieldsOf(kind: Kind, settings: KindSettings, type: ResolvedType): string[] {
  return fieldRows(kind, settings, type)
    .filter((row) => row.source !== null && 'from' in row.source && row.source.from === 'your_note')
    .map((row) => row.field);
}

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
  const noteFields = type === undefined ? ['notes'] : noteFieldsOf(kind, settingsOf, type);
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
  context: Pick<SaveContext, 'settings' | 'typesUsed' | 'features' | 'unknownTypes'>,
): Promise<Found> {
  return lookUp(marfa, page, context.settings.kinds, context.typesUsed, context);
}

/** Runs `afterSaved`, which never fails the save it follows. */
async function afterSave(
  context: SaveContext,
  page: SavedPage,
  values: PageValues,
  draft: PageDraft,
): Promise<AfterSaveFailed> {
  if (context.afterSaved === undefined) return {};
  try {
    await context.afterSaved(page, values, draft);
    return {};
  } catch (error) {
    return { afterSaveFailed: error instanceof ProblemError ? error.problem : null };
  }
}

/** The edits that make the item Marfa holds what the draft asks for. */
function differences(held: SavedPage, draft: PageDraft, tags: string[]): Change[] {
  const changes: Change[] = [];
  const note = draft.note.trim();
  if (held.note !== note) changes.push({ field: 'note', note });
  if (held.tier !== draft.tier) changes.push({ field: 'tier', tier: draft.tier });
  if (held.collection !== draft.collection) {
    changes.push({ field: 'collection', collection: draft.collection });
  }
  const add = tags.filter((tag) => !held.tags.includes(tag));
  const remove = held.tags.filter((tag) => !tags.includes(tag));
  if (add.length > 0 || remove.length > 0) changes.push({ field: 'tags', add, remove });
  return changes;
}

/**
 * Finishes a save whose item an earlier attempt made but whose answer was lost: the draft as it is now, through the
 * editor, then `afterSaved`. Answers the item as Marfa holds it afterwards.
 */
async function finishLostSave(
  marfa: Marfa,
  page: PageValues,
  draft: PageDraft,
  context: SaveContext,
  editor: Editor,
): Promise<PageSaved> {
  const held = await readSaved(marfa, draft.id, context.settings, context.catalog);
  const now = await applyChanges(
    marfa,
    held,
    differences(held, draft, cleanTags(draft.tags)),
    page,
    context,
    editor,
  );
  const after = await afterSave(context, now, page, draft);
  const kind = now.articleText ? 'article' : 'page';
  return { existing: false, page: now, kind, skipped: [], ...after };
}

/** Makes `changes` to the item through the editor, and answers it as Marfa holds it afterwards. */
async function applyChanges(
  marfa: Marfa,
  held: SavedPage,
  changes: Change[],
  page: PageValues,
  context: SaveContext,
  editor: Editor,
): Promise<SavedPage> {
  if (changes.length === 0) return held;
  const { settings, catalog } = context;
  let { version, type } = held;
  for (const change of changes) {
    ({ version, type } = await editor.edit(
      marfa,
      { id: held.id, version, type, change, page },
      { kinds: settings.kinds, catalog: () => Promise.resolve(catalog), written: context.written },
    ));
  }
  return readSaved(marfa, held.id, settings, catalog);
}

/**
 * Adds what the owner set in the draft to the page saved elsewhere since the popup looked, as `mergeChanges` says,
 * so Save loses nothing the owner typed and overwrites nothing they didn't choose.
 */
async function addToSaved(
  marfa: Marfa,
  page: PageValues,
  id: string,
  draft: PageDraft,
  context: SaveContext,
  editor: Editor,
): Promise<PageSaved> {
  const held = await readSaved(marfa, id, context.settings, context.catalog);
  const set = ownerSet(
    { ...draft, tags: cleanTags(draft.tags) },
    draftDefaults(context.settings.kinds.page),
  );
  const changes = mergeChanges(held, set);
  const now = await applyChanges(marfa, held, changes, page, context, editor);
  const after = await afterSave(context, now, page, draft);
  return { existing: true, page: now, ...(changes.length > 0 ? { added: true } : {}), ...after };
}

/**
 * Saves the page from the popup's draft. A page saved elsewhere since the popup looked is not saved again: what the
 * owner set in the draft is added to it. A page only in the Bin is saved as a new item. When an earlier attempt made
 * the item and its answer was lost, this is still that save: the draft is applied to the item and the save finishes.
 */
export async function savePage(
  marfa: Marfa,
  page: PageValues,
  draft: PageDraft,
  context: SaveContext,
  editor: Editor,
): Promise<PageSaved> {
  const found = await findPage(marfa, page, context);
  if (found.state === 'saved') {
    if (found.item.id === draft.id) return finishLostSave(marfa, page, draft, context, editor);
    return addToSaved(marfa, page, found.item.id, draft, context, editor);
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
  if (kind === 'article') {
    // Recorded before sending, so a create whose answer is lost is still known as the extension's.
    await context.written.record(
      draft.id,
      articleTextOf(context.settings.kinds, context.catalog, {
        type: type.id,
        properties: body.properties,
      }),
    );
  }
  const { item, acknowledged } = await create(marfa, draft.id, body);
  if (acknowledged) {
    if (item.state === 'trashed') {
      return {
        existing: true,
        page: await readSaved(marfa, item.id, context.settings, context.catalog),
      };
    }
    return finishLostSave(marfa, page, draft, context, editor);
  }
  const saved: SavedPage = {
    ...savedItem(item),
    note: draft.note.trim(),
    collection: draft.collection,
    tags: body.tags ?? [],
    articleText: kind === 'article',
    savedAt: item.created_at,
  };
  const after = await afterSave(context, saved, page, draft);
  const answer: PageSaved = { existing: false, page: saved, kind, skipped, ...after };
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
  return savedItem((await create(marfa, id, item)).item);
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

/** What Move to Bin moved, for Undo, and what it could not move when a later request failed. */
export interface Binned {
  ids: string[];
  notBinned?: { ids: string[]; problem: Problem | null };
}

/**
 * Moves the items to the Bin, `MOST_TRASHED` to a request, and answers those moved and those a later request could not
 * move. Marfa moves each request's items all or none, so when the first fails nothing moved, and it throws.
 */
export async function binItems(marfa: Marfa, ids: string[]): Promise<Binned> {
  for (let at = 0; at < ids.length; at += MOST_TRASHED) {
    const items = ids.slice(at, at + MOST_TRASHED).map((each) => ({ id: each }));
    try {
      await marfa.send((client) => client.POST('/items/trash-named', { body: { items } }));
    } catch (error) {
      if (at === 0) throw error;
      const problem = error instanceof ProblemError ? error.problem : null;
      return { ids: ids.slice(0, at), notBinned: { ids: ids.slice(at), problem } };
    }
  }
  return { ids };
}

/** Moves the page to the Bin, in the first request, with whatever goes with it, and answers every item moved, for Undo. */
export async function binPage(
  marfa: Marfa,
  id: string,
  goesWith: (id: string) => Promise<string[]>,
): Promise<Binned> {
  return binItems(marfa, [id, ...(await goesWith(id))]);
}

function alreadyRestored(error: unknown): boolean {
  return (
    error instanceof RefusedError && error.status === 400 && error.code === 'invalid_transition'
  );
}

/** Undo of Move to Bin: each item comes back alone, in the order named. An item already out of the Bin counts as restored. */
export async function restoreItems(marfa: Marfa, ids: string[]): Promise<SavedItem[]> {
  const restored: SavedItem[] = [];
  for (const id of ids) {
    try {
      const answer = await marfa.send((client) =>
        client.POST('/items/{id}/restore', { params: { path: { id } } }),
      );
      if ('item' in answer) restored.push(savedItem(answer.item));
    } catch (error) {
      if (!alreadyRestored(error)) throw error;
      const { item } = await marfa.send((client) =>
        client.GET('/items/{id}', { params: { path: { id }, query: { state: 'any' } } }),
      );
      restored.push(savedItem(item));
    }
  }
  return restored;
}
