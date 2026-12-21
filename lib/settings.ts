import { TYPE_ID } from './scopes';
import { isValueId, KINDS, offeredValues, type FieldSource, type Kind } from './sources';

export type Tier = 'library' | 'feed';

/** The six colors `core.highlight` takes, in the design's order. */
export const COLORS = ['yellow', 'blue', 'green', 'pink', 'orange', 'purple'] as const;
export type Color = (typeof COLORS)[number];

export interface KindSettings {
  /** Page is always on: the popup and highlights depend on it. */
  enabled: boolean;
  type: string;
  /** `page` is Highlight's Same as Page. */
  tier: Tier | 'page';
  /** A collection's item ID, or `null` for None. */
  collection: string | null;
  tags: string[];
  /** The sources the owner chose, by field; a field left out comes from the value of the same name. */
  fields: Record<string, FieldSource>;
}

/** The Highlights section of Settings (frame 20). */
export interface HighlightOptions {
  showOnPages: boolean;
  showBarOnSelection: boolean;
  defaultColor: Color;
}

export interface Settings {
  kinds: Record<Kind, KindSettings>;
  /** The Article text switch's last choice, for pages not saved yet. */
  articleText: boolean;
  highlights: HighlightOptions;
}

export const DEFAULT_TYPES: Record<Kind, string> = {
  page: 'core.bookmark',
  article: 'core.media.article',
  highlight: 'core.highlight',
  image: 'core.file.image',
  link: 'core.bookmark',
};

/** Highlight's type is always Highlight, because painting it again needs its text, color and anchor. */
export function typeIsLocked(kind: Kind): boolean {
  return kind === 'highlight';
}

const DEFAULT_TIERS: Record<Kind, KindSettings['tier']> = {
  page: 'library',
  article: 'library',
  highlight: 'page',
  image: 'library',
  link: 'feed',
};

export function defaultKind(kind: Kind): KindSettings {
  return {
    enabled: true,
    type: DEFAULT_TYPES[kind],
    tier: DEFAULT_TIERS[kind],
    collection: null,
    tags: [],
    fields: {},
  };
}

export const DEFAULT_HIGHLIGHTS: HighlightOptions = {
  showOnPages: true,
  showBarOnSelection: true,
  defaultColor: 'yellow',
};

const ITEM_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isItemId(value: string): boolean {
  return ITEM_ID.test(value);
}
const FIELD_NAME = /^[a-z][a-z0-9_]*$/;
/** Marfa's limits on an item's tags. */
const MOST_TAGS = 100;
const LONGEST_TAG = 128;

export function kindKey(kind: Kind): string {
  return `kind.${kind}`;
}
const ARTICLE_TEXT = 'articleText';
const HIGHLIGHTS = 'highlights';

/** Chrome's `storage.sync.QUOTA_BYTES_PER_ITEM`, which counts the key and the value as JSON. */
const MOST_BYTES_PER_KEY = 8192;

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** Unicode's White_Space, which Marfa's blank test uses; JavaScript's `trim` leaves U+0085 and takes U+FEFF. */
const EDGE_SPACE = /^\p{White_Space}+|\p{White_Space}+$/gu;

/**
 * Tags as Marfa takes them: trimmed, each once, at most 100, and none empty, `.` or `..` (a URL path can't name
 * them) or longer than 128 characters.
 */
export function cleanTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const tags = value
    .filter((tag): tag is string => typeof tag === 'string')
    .map((tag) => tag.replace(EDGE_SPACE, ''))
    .filter((tag) => !['', '.', '..'].includes(tag) && Array.from(tag).length <= LONGEST_TAG);
  return [...new Set(tags)].slice(0, MOST_TAGS);
}

function readSource(kind: Kind, value: unknown): FieldSource | undefined {
  if (value === null) return null;
  const source = record(value);
  const keys = Object.keys(source);
  if (keys.length !== 1) return undefined;
  if (typeof source.from === 'string' && isValueId(source.from)) {
    return offeredValues(kind).includes(source.from) ? { from: source.from } : undefined;
  }
  if (typeof source.fixed === 'string') return { fixed: source.fixed };
  if (typeof source.template === 'string') return { template: source.template };
  return undefined;
}

/**
 * A kind's settings from what `storage.sync` holds, which may be missing, partial, or written by another
 * version of the extension. Each member that doesn't read takes its default, and nothing throws.
 */
export function readKind(kind: Kind, stored: unknown): KindSettings {
  const value = record(stored);
  const fallback = defaultKind(kind);
  const fields: Record<string, FieldSource> = {};
  for (const [name, raw] of Object.entries(record(value.fields))) {
    const source = FIELD_NAME.test(name) ? readSource(kind, raw) : undefined;
    if (source !== undefined) fields[name] = source;
  }
  const tiers = kind === 'highlight' ? ['page', 'library', 'feed'] : ['library', 'feed'];
  return {
    enabled: kind === 'page' || typeof value.enabled !== 'boolean' ? true : value.enabled,
    type:
      !typeIsLocked(kind) && typeof value.type === 'string' && TYPE_ID.test(value.type)
        ? value.type
        : fallback.type,
    tier:
      typeof value.tier === 'string' && tiers.includes(value.tier)
        ? (value.tier as KindSettings['tier'])
        : fallback.tier,
    collection:
      typeof value.collection === 'string' && ITEM_ID.test(value.collection)
        ? value.collection.toLowerCase()
        : null,
    tags: cleanTags(value.tags),
    fields,
  };
}

function readHighlights(stored: unknown): HighlightOptions {
  const value = record(stored);
  const bool = (key: keyof HighlightOptions, fallback: boolean) =>
    typeof value[key] === 'boolean' ? value[key] : fallback;
  return {
    showOnPages: bool('showOnPages', DEFAULT_HIGHLIGHTS.showOnPages),
    showBarOnSelection: bool('showBarOnSelection', DEFAULT_HIGHLIGHTS.showBarOnSelection),
    defaultColor:
      COLORS.find((color) => color === value.defaultColor) ?? DEFAULT_HIGHLIGHTS.defaultColor,
  };
}

/** `chrome.storage.sync`, as far as settings use it. */
export interface SyncArea {
  get(keys: string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

export async function loadSettings(sync: SyncArea): Promise<Settings> {
  let stored: Record<string, unknown> = {};
  try {
    stored = record(await sync.get([...KINDS.map(kindKey), ARTICLE_TEXT, HIGHLIGHTS]));
  } catch {
    // Sync storage that can't be read leaves every setting at its default.
  }
  const kinds = Object.fromEntries(
    KINDS.map((kind) => [kind, readKind(kind, stored[kindKey(kind)])]),
  ) as Record<Kind, KindSettings>;
  return {
    kinds,
    articleText: stored[ARTICLE_TEXT] === true,
    highlights: readHighlights(stored[HIGHLIGHTS]),
  };
}

/** The keys whose change reaches the highlighter on open pages. */
export const ON_PAGE_KEYS: readonly string[] = [HIGHLIGHTS, kindKey('highlight')];

/** What the highlighter on a page needs of Settings: the Highlights section, and whether the Highlight kind is on. */
export interface OnPageSettings {
  highlights: HighlightOptions;
  highlightKind: boolean;
}

export async function loadOnPage(sync: Pick<SyncArea, 'get'>): Promise<OnPageSettings> {
  let stored: Record<string, unknown> = {};
  try {
    stored = record(await sync.get([...ON_PAGE_KEYS]));
  } catch {
    // As in loadSettings: what can't be read takes its default.
  }
  return {
    highlights: readHighlights(stored[HIGHLIGHTS]),
    highlightKind: readKind('highlight', stored[kindKey('highlight')]).enabled,
  };
}

/** A setting too large for one key of `storage.sync`, such as a very long template. */
export class TooLargeError extends Error {
  constructor(readonly bytes: number) {
    super(
      `The setting takes ${String(bytes)} bytes; sync storage keeps ${String(MOST_BYTES_PER_KEY)}.`,
    );
    this.name = 'TooLargeError';
  }
}

function sizeOf(key: string, value: unknown): number {
  return new TextEncoder().encode(key + JSON.stringify(value)).length;
}

async function save(sync: SyncArea, key: string, value: unknown): Promise<void> {
  const bytes = sizeOf(key, value);
  if (bytes > MOST_BYTES_PER_KEY) throw new TooLargeError(bytes);
  await sync.set({ [key]: value });
}

/** Saves a kind's settings as `readKind` reads them back. */
export function saveKind(sync: SyncArea, kind: Kind, settings: KindSettings): Promise<void> {
  return save(sync, kindKey(kind), readKind(kind, settings));
}

export function saveHighlights(sync: SyncArea, options: HighlightOptions): Promise<void> {
  return save(sync, HIGHLIGHTS, readHighlights(options));
}

export function saveArticleText(sync: SyncArea, on: boolean): Promise<void> {
  return save(sync, ARTICLE_TEXT, on);
}
