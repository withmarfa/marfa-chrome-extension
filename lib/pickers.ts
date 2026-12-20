import type { Marfa } from './marfa';
import type { Settings } from './settings';
import type { Catalog } from './types';
import { uuidv7 } from './uuid';

/** What the collection picker lists. The popup keeps these for as long as it is open, and no longer. */
export interface Collection {
  id: string;
  title: string | null;
}

export interface TagCount {
  tag: string;
  count: number;
}

const COLLECTION = 'core.collection';
/** `GET /items` answers at most 500; Find a Collection searches past them. */
export const MOST_COLLECTIONS = 500;
const MOST_FOUND = 50;

function collectionOf(item: { id: string; properties: Record<string, unknown> }): Collection {
  const title = item.properties.title;
  return { id: item.id, title: typeof title === 'string' && title.trim() !== '' ? title : null };
}

/** The owner's collections, by title. */
export async function listCollections(marfa: Marfa): Promise<Collection[]> {
  const page = await marfa.send((client) =>
    client.GET('/items', {
      params: {
        query: {
          type: COLLECTION,
          sort: 'properties.title',
          direction: 'asc',
          limit: MOST_COLLECTIONS,
        },
      },
    }),
  );
  return page.data.map((row) => collectionOf('item' in row ? row.item : row));
}

/** Find a Collection. */
export async function findCollections(marfa: Marfa, query: string): Promise<Collection[]> {
  const q = query.trim();
  if (q === '') return listCollections(marfa);
  const page = await marfa.send((client) =>
    client.GET('/search', { params: { query: { q, type: COLLECTION, limit: MOST_FOUND } } }),
  );
  return page.data.map((result) => collectionOf(result.item));
}

/** New Collection…, with the caller's ID so a second try can't make two. */
export async function newCollection(
  marfa: Marfa,
  title: string,
  id = uuidv7(),
): Promise<Collection> {
  const { item } = await marfa.send((client) =>
    client.POST('/items', { body: { id, type: COLLECTION, properties: { title: title.trim() } } }),
  );
  return collectionOf(item);
}

/** Every tag on the owner's active items, most used first, for the tag suggestions. */
export async function listTags(marfa: Marfa): Promise<TagCount[]> {
  const { data } = await marfa.send((client) => client.GET('/tags'));
  return data;
}

/** The collections named in settings, and in `also`, that this Marfa holds, as a save may go into only those. */
export async function knownCollections(
  marfa: Marfa,
  settings: Settings,
  catalog: Catalog,
  also: (string | null)[] = [],
): Promise<Set<string>> {
  const named = [...Object.values(settings.kinds).map((kind) => kind.collection), ...also];
  const ids = [...new Set(named)].filter((id) => id !== null);
  if (ids.length === 0) return new Set();
  const { data } = await marfa.send((client) => client.POST('/items/bulk-get', { body: { ids } }));
  return new Set(
    data.filter((item) => catalog.get(item.type)?.container === true).map((item) => item.id),
  );
}
