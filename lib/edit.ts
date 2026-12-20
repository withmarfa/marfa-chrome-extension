import { RefusedError, type Marfa } from './marfa';
import { fieldRows, mapItem, withType } from './mapping';
import { pageValues } from './page-read';
import type { PageValues } from './page-values';
import { ProblemError } from './problems';
import { articleTextOf, retypeBody, type StoredItem } from './retype';
import { Serial } from './serial';
import type { Color, KindSettings, Tier } from './settings';
import type { FieldSource, Kind } from './sources';
import type { Catalog } from './types';
import type { WrittenText } from './written';

/** One change the owner makes to a saved page in the popup, or to a highlight. */
export type Change =
  | { field: 'note'; note: string }
  | { field: 'color'; color: Color }
  | { field: 'tier'; tier: Tier }
  | { field: 'collection'; collection: string | null }
  | { field: 'tags'; add: string[]; remove: string[] }
  /** `restore` is the `removed` of the change being undone, which goes back in place of the page's text. */
  | { field: 'article'; on: boolean; restore?: Record<string, unknown> };

export interface EditRequest {
  id: string;
  /** The version and type the popup read. */
  version: number;
  type: string;
  change: Change;
  /** The page, for fields filled from its values; a highlight's note is changed without it. */
  page?: PageValues;
}

export interface Edited {
  version: number;
  type: string;
  tags?: string[];
  /** What turning Article text on or off took away from the item, which Undo sends back as `restore`. */
  removed?: Record<string, unknown>;
}

export interface EditContext {
  kinds: Record<Kind, KindSettings>;
  catalog: () => Promise<Catalog>;
  written: WrittenText;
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
  if (type === kinds.highlight.type) return { kind: 'highlight', settings: kinds.highlight };
  if (type === kinds.article.type) return { kind: 'article', settings: kinds.article };
  if (type === kinds.page.type) return { kind: 'page', settings: kinds.page };
  return { kind: 'page', settings: withType('page', kinds.page, catalog, type) };
}

function noteBody(
  snapshot: Snapshot,
  note: string,
  page: PageValues | undefined,
  kinds: EditContext['kinds'],
  catalog: Catalog,
): PatchBody {
  const type = catalog.get(snapshot.type);
  if (type === undefined) throw new ProblemError({ kind: 'no-type' });
  const { kind, settings } = settingsFor(kinds, catalog, snapshot.type);
  const rows = fieldRows(kind, settings, type).filter((row) => usesNote(row.source));
  const values = page === undefined ? { your_note: note.trim() } : pageValues(page, note);
  const mapped = mapItem({ kind, settings, type, values }).item.properties;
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
 * Edits saved pages one change at a time. Each item's edits, and any other work given to `inTurn`, run in turn, and
 * each edit sends the version it was made on with `version_match: exact`; when Marfa says the item changed since, the
 * change is made again on the item as it now stands.
 */
export class Editor {
  private readonly serial = new Serial();
  /** What each item reached through this worker, newer than the popup's when it edits quickly. */
  private readonly reached = new Map<string, { version: number; type: string }>();

  /** Takes its turn before `marfa` and `context` settle, so edits run in the order they were asked for. */
  edit(
    marfa: Marfa | Promise<Marfa>,
    request: EditRequest,
    context: EditContext | Promise<EditContext>,
  ): Promise<Edited> {
    return this.inTurn(request.id, async () => {
      const edited = await this.apply(await marfa, request, await context);
      this.reached.set(request.id, { version: edited.version, type: edited.type });
      return edited;
    });
  }

  /** Runs `work` on the item after the edits asked before it, such as moving it to the Bin. */
  inTurn<T>(id: string, work: () => Promise<T>): Promise<T> {
    return this.serial.run(id, work);
  }

  private async apply(marfa: Marfa, request: EditRequest, context: EditContext): Promise<Edited> {
    const { id, change } = request;
    const reached = this.reached.get(id);
    const known =
      reached !== undefined && reached.version > request.version
        ? reached
        : { version: request.version, type: request.type };
    if (change.field === 'tags') return this.tags(marfa, id, change, known);
    let snapshot: Snapshot =
      change.field === 'article' ? await read(marfa, id) : { ...known, properties: {} };
    let catalog: Catalog | undefined;
    const catalogNow = async () => (catalog ??= await context.catalog());
    for (let tries = 1; ; tries++) {
      let removed: Record<string, unknown> | undefined;
      let body: PatchBody;
      switch (change.field) {
        case 'tier':
          body = { tier: change.tier };
          break;
        case 'color':
          body = { properties: { color: change.color } };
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
          if (request.page === undefined) throw new Error('Article text needs the page.');
          const { kinds, written } = context;
          const types = await catalogNow();
          const retyped = retypeBody({
            to: change.on ? 'article' : 'page',
            kinds,
            catalog: types,
            item: snapshot,
            values: pageValues(request.page),
            text: change.restore,
            ownText: await written.isOwn(id, articleTextOf(kinds, types, snapshot)),
          });
          // Recorded before sending, so a write whose answer is lost is still known as the extension's.
          if (change.on && change.restore === undefined) {
            await written.record(id, articleTextOf(kinds, types, retyped.body));
          }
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
  private async tags(
    marfa: Marfa,
    id: string,
    change: Extract<Change, { field: 'tags' }>,
    { version, type }: { version: number; type: string },
  ): Promise<Edited> {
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
    return tags === undefined ? { version, type } : { version, type, tags };
  }
}
