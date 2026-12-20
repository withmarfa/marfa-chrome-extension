import { TYPE_ID } from './scopes';
import type { Area } from './session';
import type { SyncArea } from './settings';

const TYPES_USED = 'typesUsed';
/** With the current Page and Article types, within the ten types one lookup may name. */
const MOST_TYPES_USED = 8;

/** The types pages were saved as, newest first, so a page saved before the owner changed Page's type still reads as saved. */
export async function loadTypesUsed(sync: SyncArea): Promise<string[]> {
  try {
    const stored = (await sync.get([TYPES_USED]))[TYPES_USED];
    return Array.isArray(stored)
      ? stored
          .filter((type): type is string => typeof type === 'string' && TYPE_ID.test(type))
          .slice(0, MOST_TYPES_USED)
      : [];
  } catch {
    return [];
  }
}

export async function rememberType(sync: SyncArea, type: string): Promise<void> {
  const used = await loadTypesUsed(sync);
  if (used[0] === type) return;
  const next = [type, ...used.filter((each) => each !== type)].slice(0, MOST_TYPES_USED);
  await sync.set({ [TYPES_USED]: next });
}

/**
 * The types each Marfa refused as unknown, by its address, kept for the browser session. `typesUsed` is synced, so a
 * profile on another Marfa can name types this one never had.
 */
export interface UnknownTypes {
  of(origin: string): Promise<string[]>;
  add(origin: string, types: string[]): Promise<void>;
}

const UNKNOWN_TYPES = 'unknownTypes';

/** `UnknownTypes` kept in `area`, which is `chrome.storage.session` in the worker. */
export function unknownTypesIn(area: Pick<Area, 'get' | 'set'>): UnknownTypes {
  const all = async (): Promise<Record<string, string[]>> => {
    const stored = (await area.get(UNKNOWN_TYPES))[UNKNOWN_TYPES];
    return stored !== null && typeof stored === 'object'
      ? (stored as Record<string, string[]>)
      : {};
  };
  return {
    of: async (origin) => (await all())[origin] ?? [],
    add: async (origin, types) => {
      const stored = await all();
      const known = new Set([...(stored[origin] ?? []), ...types]);
      await area.set({ [UNKNOWN_TYPES]: { ...stored, [origin]: [...known] } });
    },
  };
}
