import type { Change } from './edit';
import { draftDefaults, hasOwnerInput, noteAfter, ownerSet } from './merge';
import { MOST_COLLECTIONS, type Collection } from './pickers';
import type { PageDraft, PageSaved, SavedPage } from './save';
import type { Area } from './session';
import { cleanTags, type KindSettings, type Tier } from './settings';
import { tagChange } from './tags';
import { uuidv7 } from './uuid';

/** What the popup holds for a page not saved yet. `newCollection` is made in the picker and created at Save. */
export interface PopupDraft extends PageDraft {
  newCollection: Collection | null;
}

/** The page an address shows: the address without its fragment, or `null` when it isn't one. */
export function pageOf(address: string): string | null {
  if (!URL.canParse(address)) return null;
  const url = new URL(address);
  url.hash = '';
  return url.href;
}

/** A draft belongs to one page: the same address but for its fragment. */
export function samePage(one: string, other: string): boolean {
  const page = pageOf(one);
  return page !== null && page === pageOf(other);
}

interface NewDraft {
  id: string;
  page: Pick<KindSettings, 'tier' | 'collection' | 'tags'>;
  /** The Article text switch's last choice. */
  articleText: boolean;
  hasArticle: boolean;
}

export function newDraft({ id, page, articleText, hasArticle }: NewDraft): PopupDraft {
  return {
    id,
    highlight: uuidv7(),
    note: '',
    ...draftDefaults(page),
    articleText: articleText && hasArticle,
    newCollection: null,
  };
}

/**
 * What the popup shows when the lookup finds the page saved: the draft, while it holds something the owner set
 * (Save then adds it to the saved page), so nothing they typed is dropped unseen; else the saved page.
 */
export function opensOn(
  draft: PopupDraft,
  page: Pick<KindSettings, 'tier' | 'collection' | 'tags'>,
): 'draft' | 'saved' {
  return hasOwnerInput(ownerSet(draft, draftDefaults(page))) ? 'draft' : 'saved';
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

/** What the form shows: the draft of a page not saved yet, or the saved page. */
export type Fields = Omit<PageDraft, 'id' | 'highlight'>;

/** A draft of what the form shows, with an ID of its own, so its Save can't answer an item made before. */
function nextDraft({ note, tier, collection, tags, articleText }: Fields): PopupDraft {
  return {
    id: uuidv7(),
    highlight: uuidv7(),
    note,
    tier,
    collection,
    tags: [...tags],
    articleText,
    newCollection: null,
  };
}

/**
 * The draft Ready shows: the same one while the page is not saved, or, once the saved page leaves the form (Move to
 * Bin, a delete elsewhere), a new one from the fields it showed.
 */
export function readyDraft(draft: PopupDraft, saved: Fields | null): PopupDraft {
  return saved === null ? draft : nextDraft(saved);
}

/**
 * What Try Again sends when Save saved the page but not the highlight: Save's own IDs, which find the page and make
 * the highlight once, with what the form shows now, so the save changes nothing the owner has changed since.
 */
export function highlightAgain(
  sent: PageDraft,
  { note, tier, collection, tags, articleText }: Fields,
): PageDraft {
  return { ...sent, note: note.trim(), tier, collection, tags: [...tags], articleText };
}

export type AfterSave =
  /** The save's own item, made by an attempt whose answer was lost, is in the Bin, which Restore brings back. */
  | { kind: 'in-bin'; page: SavedPage; draft: PopupDraft }
  | {
      kind: 'saved';
      page: SavedPage;
      /** The page was saved elsewhere, and Save added the draft to it. */
      added: boolean;
      savedAt: Date;
      draft: PopupDraft;
      /** The saved page, with what the owner changed while it saved in place of Marfa's older values. */
      shown: Fields;
      /** What the owner changed while it saved, to send as edits. */
      changes: Change[];
      /** A collection named in the picker while it saved, to make before choosing it. */
      make: Collection | null;
    };

/** What the popup does with Save's answer, given what Save sent and the draft as it stands now. */
export function afterSave(
  saved: PageSaved,
  sent: Fields,
  now: PopupDraft,
  at = new Date(),
): AfterSave {
  const draft = nextDraft(now);
  const { page } = saved;
  if (saved.existing && page.state === 'trashed') return { kind: 'in-bin', page, draft };
  const shown: Fields = {
    note: page.note,
    tier: page.tier,
    collection: page.collection,
    tags: [...page.tags],
    articleText: page.articleText,
  };
  const changes: Change[] = [];
  let make: Collection | null = null;
  if (now.note !== sent.note) {
    shown.note = noteAfter(page.note, sent.note, now.note);
    changes.push({ field: 'note', note: shown.note });
  }
  if (now.tier !== sent.tier) {
    shown.tier = now.tier;
    changes.push({ field: 'tier', tier: now.tier });
  }
  if (now.collection !== sent.collection) {
    if (now.newCollection !== null && now.newCollection.id === now.collection) {
      make = now.newCollection;
    } else {
      shown.collection = now.collection;
      changes.push({ field: 'collection', collection: now.collection });
    }
  }
  const tags = tagChange(sent.tags, now.tags);
  if (tags.add.length > 0 || tags.remove.length > 0) {
    shown.tags = [...page.tags.filter((tag) => !tags.remove.includes(tag)), ...tags.add];
    changes.push({ field: 'tags', ...tags });
  }
  if (now.articleText !== sent.articleText) {
    shown.articleText = now.articleText;
    changes.push({ field: 'article', on: now.articleText });
  }
  const savedAt = saved.existing ? new Date(page.savedAt) : at;
  const added = saved.existing && saved.added === true;
  return { kind: 'saved', page, added, savedAt, draft, shown, changes, make };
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
  const { id, highlight, note, tier, collection, tags, articleText } = draft;
  const newCollection = readCollection(draft.newCollection);
  if (
    typeof id !== 'string' ||
    typeof highlight !== 'string' ||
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
    highlight,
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
