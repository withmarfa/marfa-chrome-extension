import { RefusedError, type Marfa } from './marfa';
import { fieldRows, mapItem, withType } from './mapping';
import { pageValues } from './page-read';
import type { PageValues } from './page-values';
import { ProblemError } from './problems';
import { retypeBody, type StoredItem } from './retype';
import { Serial } from './serial';
import type { KindSettings, Tier } from './settings';
import type { FieldSource, Kind } from './sources';
import type { Catalog } from './types';

/** One change the owner makes to a saved page in the popup. */
export type Change =
  | { field: 'note'; note: string }
  | { field: 'tier'; tier: Tier }
  | { field: 'collection'; collection: string | null }
  | { field: 'tags'; add: string[]; remove: string[] }
  /** `restore` is what turning the text off removed, for Undo. */
  | { field: 'article'; on: boolean; restore?: Record<string, unknown> };

export interface EditRequest {
  id: string;
  /** The version and type the popup read. */
  version: number;
  type: string;
  change: Change;
  /** The page, for fields filled from its values. */
  page: PageValues;
}

export interface Edited {
  version: number;
  type: string;
  tags?: string[];
  /** What turning Article text off removed, which Undo sends back. */
  removed?: Record<string, unknown>;
}

export interface EditContext {
  kinds: Record<Kind, KindSettings>;
  catalog: () => Promise<Catalog>;
}

/** A first try and three more, each on the item as Marfa last answered it. */
const MOST_TRIES = 4;

interface Snapshot extends StoredItem {
  version: number;
}

type PatchBody = Record<string, unknown>;

function usesNote(source: FieldSource): boolean {
  if (source === null) return false;
  if ('from' in source) return source.from === 'your_note';
  return 'template' in source && /\{\{\s*your_note\s*\}\}/.test(source.template);
}

/** The settings a saved item's type is read with: its kind's, or Page's moved to a type used before. */
export function settingsFor(
  kinds: EditContext['kinds'],
  catalog: Catalog,
  type: string,
): { kind: Kind; settings: KindSettings } {
  if (type === kinds.article.type) return { kind: 'article', settings: kinds.article };
  if (type === kinds.page.type) return { kind: 'page', settings: kinds.page };
  return { kind: 'page', settings: withType('page', kinds.page, catalog, type) };
}

function noteBody(
  snapshot: Snapshot,
  note: string,
  page: PageValues,
  kinds: EditContext['kinds'],
  catalog: Catalog,
): PatchBody {
  const type = catalog.get(snapshot.type);
  if (type === undefined) throw new ProblemError({ kind: 'no-type' });
  const { kind, settings } = settingsFor(kinds, catalog, snapshot.type);
  const rows = fieldRows(kind, settings, type).filter((row) => usesNote(row.source));
  const mapped = mapItem({ kind, settings, type, values: pageValues(page, note) }).item.properties;
  const properties: Record<string, unknown> = {};
  const cleared: string[] = [];
  for (const row of rows) {
    if (Object.hasOwn(mapped, row.field)) properties[row.field] = mapped[row.field];
    else if (!row.required) cleared.push(row.field);
  }
  return cleared.length > 0 ? { properties, clear_properties: cleared } : { properties };
}

function snapshotIn(error: RefusedError): Snapshot | null {
  const current = (error.body as { current?: Partial<Snapshot> } | undefined)?.current;
  return typeof current?.version === 'number' && typeof current.type === 'string'
    ? { version: current.version, type: current.type, properties: current.properties ?? {} }
    : null;
}

async function read(marfa: Marfa, id: string): Promise<Snapshot> {
  const { item } = await marfa.send((client) =>
    client.GET('/items/{id}', { params: { path: { id } } }),
  );
  return { version: item.version, type: item.type, properties: item.properties };
}

/**
 * Edits saved pages one change at a time. Each item's edits run in turn, and each sends the version it was made on
 * with `version_match: exact`; when Marfa says the item changed since, the change is made again on the item as it
 * now stands.
 */
export class Editor {
  private readonly serial = new Serial();
  /** The version each item reached through this worker, newer than the popup's when it edits quickly. */
  private readonly versions = new Map<string, number>();

  edit(marfa: Marfa, request: EditRequest, context: EditContext): Promise<Edited> {
    return this.serial.run(request.id, async () => {
      const edited = await this.apply(marfa, request, context);
      this.versions.set(request.id, edited.version);
      return edited;
    });
  }

  private async apply(marfa: Marfa, request: EditRequest, context: EditContext): Promise<Edited> {
    const { id, change } = request;
    const known = Math.max(request.version, this.versions.get(id) ?? 0);
    if (change.field === 'tags') return this.tags(marfa, request, known);
    let snapshot: Snapshot =
      change.field === 'article'
        ? await read(marfa, id)
        : { version: known, type: request.type, properties: {} };
    let catalog: Catalog | undefined;
    const catalogNow = async () => (catalog ??= await context.catalog());
    for (let tries = 1; ; tries++) {
      let removed: Record<string, unknown> | undefined;
      let body: PatchBody;
      switch (change.field) {
        case 'tier':
          body = { tier: change.tier };
          break;
        case 'collection':
          body = {
            edges: { 'in-collection': change.collection === null ? [] : [change.collection] },
          };
          break;
        case 'note':
          body = noteBody(snapshot, change.note, request.page, context.kinds, await catalogNow());
          break;
        case 'article': {
          const retyped = retypeBody({
            to: change.on ? 'article' : 'page',
            kinds: context.kinds,
            catalog: await catalogNow(),
            item: snapshot,
            values: pageValues(request.page),
            text: change.restore,
          });
          body = { ...retyped.body };
          removed = retyped.removed;
          break;
        }
      }
      try {
        const { item } = await marfa.send((client) =>
          client.PATCH('/items/{id}', {
            params: { path: { id } },
            body: { ...body, version: snapshot.version, version_match: 'exact' },
          }),
        );
        return removed === undefined
          ? { version: item.version, type: item.type }
          : { version: item.version, type: item.type, removed };
      } catch (error) {
        const conflict =
          error instanceof RefusedError &&
          error.status === 409 &&
          error.code === 'version_conflict';
        if (!conflict || tries >= MOST_TRIES) throw error;
        snapshot = snapshotIn(error) ?? (await read(marfa, id));
      }
    }
  }

  /** Adding and removing a tag never conflicts and never moves the version, so neither sends one. */
  private async tags(marfa: Marfa, request: EditRequest, version: number): Promise<Edited> {
    const { id, change } = request;
    if (change.field !== 'tags') throw new TypeError('not a tag change');
    let tags: string[] | undefined;
    if (change.add.length > 0) {
      ({ tags } = await marfa.send((client) =>
        client.POST('/items/{id}/tags', { params: { path: { id } }, body: { tags: change.add } }),
      ));
    }
    for (const tag of change.remove) {
      ({ tags } = await marfa.send((client) =>
        client.DELETE('/items/{id}/tags/{tag}', { params: { path: { id, tag } } }),
      ));
    }
    return tags === undefined
      ? { version, type: request.type }
      : { version, type: request.type, tags };
  }
}
