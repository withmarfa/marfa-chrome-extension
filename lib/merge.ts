import type { Change } from './edit';
import type { PageDraft, SavedPage } from './save';
import type { KindSettings, Tier } from './settings';

/** What a new draft starts from: the Page kind's tier, collection and tags. */
export interface DraftDefaults {
  tier: Tier;
  collection: string | null;
  tags: string[];
}

export function draftDefaults(page: Pick<KindSettings, 'tier' | 'collection' | 'tags'>) {
  return {
    tier: page.tier === 'feed' ? 'feed' : 'library',
    collection: page.collection,
    tags: [...page.tags],
  } satisfies DraftDefaults;
}

/** What the owner put in a draft beyond what it started with. Clearing a field is not something to add elsewhere. */
export interface OwnerSet {
  note: string;
  tier: Tier | null;
  collection: string | null;
  tags: string[];
}

export function ownerSet(
  draft: Pick<PageDraft, 'note' | 'tier' | 'collection' | 'tags'>,
  defaults: DraftDefaults,
): OwnerSet {
  return {
    note: draft.note.trim(),
    tier: draft.tier === defaults.tier ? null : draft.tier,
    collection: draft.collection === defaults.collection ? null : draft.collection,
    tags: draft.tags.filter((tag) => !defaults.tags.includes(tag)),
  };
}

export function hasOwnerInput(set: OwnerSet): boolean {
  return set.note !== '' || set.tier !== null || set.collection !== null || set.tags.length > 0;
}

/** Two notes as one, the first kept whole, a blank line between. */
export function joinNotes(first: string, second: string): string {
  if (first === '') return second;
  if (second === '') return first;
  return `${first}\n\n${second}`;
}

/**
 * The edits that add what the owner set in a draft to a page saved elsewhere, losing nothing it holds: the note goes
 * after the item's own, unless the item's note holds it already; tags are added, never removed. A tier or collection
 * the owner chose replaces the item's, as Save asked.
 */
export function mergeChanges(held: SavedPage, set: OwnerSet): Change[] {
  const changes: Change[] = [];
  if (set.note !== '' && !held.note.includes(set.note)) {
    changes.push({ field: 'note', note: joinNotes(held.note, set.note) });
  }
  if (set.tier !== null && set.tier !== held.tier) changes.push({ field: 'tier', tier: set.tier });
  if (set.collection !== null && set.collection !== held.collection) {
    changes.push({ field: 'collection', collection: set.collection });
  }
  const add = set.tags.filter((tag) => !held.tags.includes(tag));
  if (add.length > 0) changes.push({ field: 'tags', add, remove: [] });
  return changes;
}

/**
 * The note to show once Save answers, when the owner typed on while it saved: Marfa's note with the part Save sent
 * replaced by what the form holds now, or, when Marfa's note doesn't end with it, what the form holds after it.
 */
export function noteAfter(held: string, sent: string, now: string): string {
  const sentNote = sent.trim();
  if (sentNote !== '' && held.endsWith(sentNote)) {
    return held.slice(0, held.length - sentNote.length) + now;
  }
  return joinNotes(held, now);
}
