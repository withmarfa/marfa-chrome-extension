import { MOST_COLLECTIONS, type Collection } from './pickers';
import type { PageDraft } from './save';
import { cleanTags, type KindSettings, type Tier } from './settings';
import type { Area } from './session';

/** What the popup holds for a page not saved yet. `newCollection` is made in the picker and created at Save. */
export interface PopupDraft extends PageDraft {
  newCollection: Collection | null;
}

/** A draft belongs to one page: the same address but for its fragment. */
export function samePage(one: string, other: string): boolean {
  if (!URL.canParse(one) || !URL.canParse(other)) return false;
  const [a, b] = [new URL(one), new URL(other)];
  a.hash = '';
  b.hash = '';
  return a.href === b.href;
}

export interface DraftDefaults {
  id: string;
  page: Pick<KindSettings, 'tier' | 'collection' | 'tags'>;
  /** The Article text switch's last choice. */
  articleText: boolean;
  hasArticle: boolean;
}

export function newDraft({ id, page, articleText, hasArticle }: DraftDefaults): PopupDraft {
  return {
    id,
    note: '',
    tier: page.tier === 'feed' ? 'feed' : 'library',
    collection: page.collection,
    tags: [...page.tags],
    articleText: articleText && hasArticle,
    newCollection: null,
  };
}

/** What Save sends: the collection to make first, when the draft chose one made in the picker, and the draft. */
export function toSend(popup: PopupDraft): { make: Collection | null; draft: PageDraft } {
  const { newCollection, ...draft } = popup;
  return {
    make: newCollection !== null && newCollection.id === draft.collection ? newCollection : null,
    draft,
  };
}

/** Drops a chosen collection Marfa no longer has, which it would refuse at Save. */
export function knownCollection(draft: PopupDraft, listed: Collection[]): PopupDraft {
  const id = draft.collection;
  if (id === null || id === draft.newCollection?.id || listed.length >= MOST_COLLECTIONS) {
    return draft;
  }
  return listed.some((each) => each.id === id) ? draft : { ...draft, collection: null };
}

const TIERS: readonly Tier[] = ['library', 'feed'];

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readCollection(value: unknown): Collection | null | undefined {
  if (value === null) return null;
  const made = record(value);
  if (typeof made?.id !== 'string' || typeof made.title !== 'string') return undefined;
  return { id: made.id, title: made.title };
}

function readDraft(value: unknown): PopupDraft | null {
  const draft = record(value);
  if (draft === null) return null;
  const { id, note, tier, collection, tags, articleText } = draft;
  const newCollection = readCollection(draft.newCollection);
  if (
    typeof id !== 'string' ||
    typeof note !== 'string' ||
    !TIERS.includes(tier as Tier) ||
    (collection !== null && typeof collection !== 'string') ||
    !Array.isArray(tags) ||
    typeof articleText !== 'boolean' ||
    newCollection === undefined
  ) {
    return null;
  }
  return {
    id,
    note,
    tier: tier as Tier,
    collection,
    tags: cleanTags(tags),
    articleText,
    newCollection,
  };
}

/**
 * Unsaved edits per tab, in `chrome.storage.session`, with the address they belong to. The popup restores one
 * only for the same page; the worker drops it when the tab goes elsewhere or closes.
 */
export class Drafts {
  constructor(private readonly area: Area) {}

  private key(tabId: number): string {
    return `draft.${String(tabId)}`;
  }

  private async stored(tabId: number): Promise<{ address: string; draft: unknown } | null> {
    const key = this.key(tabId);
    const stored = record((await this.area.get(key))[key]);
    return typeof stored?.address === 'string'
      ? { address: stored.address, draft: stored.draft }
      : null;
  }

  async load(tabId: number, address: string): Promise<PopupDraft | null> {
    const stored = await this.stored(tabId);
    if (stored === null) return null;
    if (!samePage(stored.address, address)) {
      await this.drop(tabId);
      return null;
    }
    return readDraft(stored.draft);
  }

  keep(tabId: number, address: string, draft: PopupDraft): Promise<void> {
    return this.area.set({ [this.key(tabId)]: { address, draft } });
  }

  drop(tabId: number): Promise<void> {
    return this.area.remove(this.key(tabId));
  }

  async navigated(tabId: number, address: string): Promise<void> {
    const stored = await this.stored(tabId);
    if (stored !== null && !samePage(stored.address, address)) await this.drop(tabId);
  }
}
