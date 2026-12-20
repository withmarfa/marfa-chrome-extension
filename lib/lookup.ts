import type { components } from '@withmarfa/client';
import { RefusedError, type Marfa } from './marfa';
import { resolveKind } from './mapping';
import type { KindSettings } from './settings';
import { typeCatalog, type Catalog } from './types';
import type { UnknownTypes } from './types-used';

export type AddressedItem = components['schemas']['AddressedItem'];

/** What Marfa holds at a page's address. */
export type Found =
  | { state: 'ready'; unsupported?: true }
  | { state: 'saved'; item: AddressedItem }
  | { state: 'binned'; item: AddressedItem };

interface AddressResult {
  items: AddressedItem[];
}

/** The page's addresses as Chrome and the page give them. */
export interface PageAddress {
  address: string;
  canonical: string | null;
}

/** Marfa's limit on the types one lookup names. */
const MOST_TYPES = 10;

/** The canonical first, since a page saves it as its `url`. */
export function addressesOf(page: PageAddress): string[] {
  return [...new Set([page.canonical ?? page.address, page.address])];
}

export type PageKinds = Record<'page' | 'article', KindSettings>;

/**
 * The current Page and Article types, then those used before, so a page saved as an earlier type still reads as
 * saved, leaving out those this Marfa said it doesn't have.
 */
export function typesToFind(
  kinds: PageKinds,
  used: readonly string[],
  unknown: readonly string[] = [],
): string[] {
  return [...new Set([kinds.page.type, kinds.article.type, ...used])]
    .filter((type) => !unknown.includes(type))
    .slice(0, MOST_TYPES);
}

const STATE_ORDER: Record<string, number> = { active: 0, archived: 1, trashed: 2 };

/**
 * One answer for the page from Marfa's answer for each address. An active item wins over an archived one, then an
 * item at an earlier address, then the oldest (Marfa sorts each address's items by ID, and IDs grow with time).
 */
export function combine(results: readonly AddressResult[]): Found {
  const ranked = results
    .flatMap((result, at) =>
      result.items.map((item) => ({ item, at, rank: STATE_ORDER[item.state] })),
    )
    .filter((each) => each.rank !== undefined)
    .sort(
      (a, b) => (a.rank ?? 0) - (b.rank ?? 0) || a.at - b.at || a.item.id.localeCompare(b.item.id),
    );
  const first = ranked[0]?.item;
  if (first === undefined) return { state: 'ready' };
  return { state: first.state === 'trashed' ? 'binned' : 'saved', item: first };
}

export type Features = Map<string, Promise<Set<string>>>;

/** What `GET /` says this Marfa can do, asked once for each address. */
export function featuresOf(marfa: Marfa, cache: Features): Promise<Set<string>> {
  let features = cache.get(marfa.origin);
  if (features === undefined) {
    features = marfa
      .send((client) => client.GET('/'))
      .then((described) => new Set(described.features));
    features.catch(() => cache.delete(marfa.origin));
    cache.set(marfa.origin, features);
  }
  return features;
}

export async function catalogOf(marfa: Marfa): Promise<Catalog> {
  const listed = await marfa.send((client) => client.GET('/types'));
  return typeCatalog(listed.data);
}

function find(marfa: Marfa, addresses: string[], types: string[]): Promise<Found> {
  return marfa
    .send((client) =>
      client.POST('/items/addresses', {
        body: { addresses, state: ['active', 'archived', 'trashed'], fields: ['url'], type: types },
      }),
    )
    .then((answer) => combine(answer.data));
}

export interface LookupMemory {
  features: Features;
  unknownTypes: UnknownTypes;
}

/**
 * Whether the page is saved, in the Bin, or not in Marfa, in one request for both addresses. When Marfa refuses a
 * type, it asks again with the types Marfa lists, and remembers those it doesn't have so the next lookup leaves them
 * out.
 */
export async function lookUp(
  marfa: Marfa,
  page: PageAddress,
  kinds: PageKinds,
  used: readonly string[],
  memory: LookupMemory,
): Promise<Found> {
  if (!(await featuresOf(marfa, memory.features)).has('addresses')) {
    return { state: 'ready', unsupported: true };
  }
  const addresses = addressesOf(page);
  const types = typesToFind(kinds, used, await memory.unknownTypes.of(marfa.origin));
  if (types.length === 0) return { state: 'ready' };
  let unknownType: boolean;
  try {
    return await find(marfa, addresses, types);
  } catch (error) {
    if (!(error instanceof RefusedError)) throw error;
    unknownType = error.status === 400 && error.code === 'unknown_type';
    const refused = unknownType || (error.status === 403 && error.code === 'type_not_permitted');
    if (!refused) throw error;
  }
  const catalog = await catalogOf(marfa);
  if (unknownType) {
    await memory.unknownTypes.add(
      marfa.origin,
      types.filter((type) => !catalog.has(type)),
    );
  }
  const known = [
    resolveKind('page', kinds.page, catalog, new Set()).type?.id,
    resolveKind('article', kinds.article, catalog, new Set()).type?.id,
    ...used.filter((type) => catalog.has(type)),
  ].filter((type) => type !== undefined);
  const again = [...new Set(known)].slice(0, MOST_TYPES);
  return again.length === 0 ? { state: 'ready' } : find(marfa, addresses, again);
}
