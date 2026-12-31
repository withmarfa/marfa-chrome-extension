import { browser } from 'wxt/browser';
import type { Change, EditRequest, Edited } from './edit';
import type { Highlight, NewHighlight } from './highlights';
import type { PageAddress } from './lookup';
import type { KindView } from './mapping';
import type { PageRead } from './page-read';
import type { PageMetadata, PageValues } from './page-values';
import type { Picture } from './picture';
import type { Collection, TagCount } from './pickers';
import type { Problem } from './problems';
import type { OnPageSettings } from './settings';
import type { FromTab } from './router';
import type {
  Binned,
  FromPage,
  ImageTarget,
  LinkTarget,
  PageDraft,
  PageSaved,
  SavedItem,
  SavedPage,
} from './save';
import type { Begin, Began, Status } from './session';
import type { Kind } from './sources';

/** What the popup's lookup answers: the saved page, filled in, when Marfa has it. */
export type Lookup =
  { state: 'ready'; unsupported?: true } | { state: 'saved' | 'binned'; page: SavedPage };

/** What a highlight's card changes. */
export type HighlightChange = Extract<Change, { field: 'color' | 'note' }>;

/**
 * The highlights of the page a content script is in, once the page is saved, with the settings the highlighter
 * follows, which it can't read itself: `chrome.storage.sync` is closed to content scripts. `unreadable`: the
 * worker couldn't read the tab, as once its access has ended, so whether the page is saved isn't known.
 */
export type PageHighlights = { settings: OnPageSettings } & (
  { saved: false; unreadable?: true } | { saved: true; highlights: Highlight[] }
);

/**
 * What a page asks the service worker, which holds the tokens and makes every request to Marfa. A content script
 * asks only about highlights of the page it is in or was shown: `page-highlights` and the three after it.
 */
export type Request =
  | { kind: 'status' }
  | { kind: 'begin'; begin: Begin }
  | { kind: 'finish'; answer: string | null }
  | { kind: 'refresh-profile' }
  | { kind: 'disconnect' }
  | { kind: 'change-address' }
  | { kind: 'kinds' }
  | { kind: 'page-values'; tabId: number; article?: false }
  | { kind: 'page-picture'; tabId: number; page: Pick<PageMetadata, 'image' | 'favicon'> }
  | { kind: 'lookup'; tabId: number; page: PageAddress }
  | { kind: 'save-page'; tabId: number; page: PageValues; draft: PageDraft }
  | { kind: 'edit-page'; edit: EditRequest }
  /** `rest`: the page is in the Bin already; move its highlights still out of it. */
  | { kind: 'bin'; tabId: number; address: string; id: string; rest?: true }
  | { kind: 'restore'; tabId: number; address: string; ids: string[] }
  | { kind: 'collections'; query?: string }
  | { kind: 'new-collection'; title: string; id: string }
  | { kind: 'tags' }
  | { kind: 'set-type'; of: Kind; type: string }
  | { kind: 'save-link'; link: LinkTarget; page: FromPage; id?: string }
  | { kind: 'save-image'; tabId: number; image: ImageTarget; page: FromPage; id?: string }
  | { kind: 'highlights'; pageId: string }
  | { kind: 'page-highlights' }
  | { kind: 'add-highlight'; highlight: NewHighlight }
  | { kind: 'change-highlight'; id: string; change: HighlightChange }
  | { kind: 'delete-highlight'; id: string };

export interface Answers {
  status: Status;
  begin: Began;
  finish: Status;
  'refresh-profile': Status;
  disconnect: { confirmed: boolean };
  'change-address': { confirmed: boolean };
  kinds: Record<Kind, KindView>;
  'page-values': PageRead;
  'page-picture': Picture | null;
  lookup: Lookup;
  'save-page': PageSaved;
  'edit-page': Edited;
  bin: Binned;
  restore: SavedItem[];
  collections: Collection[];
  'new-collection': Collection;
  tags: TagCount[];
  'set-type': Record<Kind, KindView>;
  'save-link': SavedItem;
  'save-image': SavedItem;
  highlights: Highlight[];
  'page-highlights': PageHighlights;
  'add-highlight': Highlight;
  'change-highlight': Edited;
  'delete-highlight': null;
}

/** The worker's answer to a request, typed by its kind; `tab` is set only for a content script's. */
export type Answer = <R extends Request>(request: R, tab?: FromTab) => Promise<Answers[R['kind']]>;

export type Reply<K extends Request['kind']> =
  { ok: true; value: Answers[K] } | { ok: false; problem: Problem | null; signedOut?: boolean };

/**
 * What the worker tells the highlighter in a tab: read the page's highlights again, the tab's address changed, or
 * the settings it follows changed.
 */
export type ToHighlighter =
  | { kind: 'marfa-for-chrome.refresh' }
  | { kind: 'marfa-for-chrome.navigated' }
  | { kind: 'marfa-for-chrome.settings'; settings: OnPageSettings };

export function isToHighlighter(message: unknown): message is ToHighlighter {
  const { kind, settings } = (message ?? {}) as { kind?: unknown; settings?: unknown };
  if (kind === 'marfa-for-chrome.settings')
    return typeof settings === 'object' && settings !== null;
  return kind === 'marfa-for-chrome.refresh' || kind === 'marfa-for-chrome.navigated';
}

/** Thrown in a page when the worker answered with a refusal. */
export class AskError extends Error {
  constructor(
    readonly problem: Problem | null,
    readonly signedOut: boolean,
  ) {
    super(problem?.kind ?? (signedOut ? 'signed-out' : 'failed'));
    this.name = 'AskError';
  }
}

export async function ask<R extends Request>(request: R): Promise<Answers[R['kind']]> {
  const reply = await browser.runtime.sendMessage<R, Reply<R['kind']>>(request);
  if (reply.ok) return reply.value;
  throw new AskError(reply.problem, reply.signedOut === true);
}
