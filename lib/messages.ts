import { browser } from 'wxt/browser';
import type { EditRequest, Edited } from './edit';
import type { PageAddress } from './lookup';
import type { KindView } from './mapping';
import type { PageRead } from './page-read';
import type { PageMetadata, PageValues } from './page-values';
import type { Picture } from './picture';
import type { Collection, TagCount } from './pickers';
import type { Problem } from './problems';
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

/** What a page asks the service worker, which holds the tokens and makes every request to Marfa. */
export type Request =
  | { kind: 'status' }
  | { kind: 'begin'; begin: Begin }
  | { kind: 'finish'; answer: string | null }
  | { kind: 'refresh-profile' }
  | { kind: 'disconnect' }
  | { kind: 'change-address' }
  | { kind: 'kinds' }
  | { kind: 'page-values'; tabId: number }
  | { kind: 'page-picture'; tabId: number; page: Pick<PageMetadata, 'image' | 'favicon'> }
  | { kind: 'lookup'; tabId: number; page: PageAddress }
  | { kind: 'save-page'; tabId: number; page: PageValues; draft: PageDraft }
  | { kind: 'edit-page'; edit: EditRequest }
  | { kind: 'bin'; tabId: number; address: string; id: string }
  | { kind: 'restore'; tabId: number; address: string; ids: string[] }
  | { kind: 'collections'; query?: string }
  | { kind: 'new-collection'; title: string; id: string }
  | { kind: 'tags' }
  | { kind: 'set-type'; of: Kind; type: string }
  | { kind: 'save-link'; link: LinkTarget; page: FromPage; id?: string }
  | { kind: 'save-image'; tabId: number; image: ImageTarget; page: FromPage; id?: string };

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
}

/** The worker's answer to a request, typed by its kind. */
export type Answer = <R extends Request>(request: R) => Promise<Answers[R['kind']]>;

export type Reply<K extends Request['kind']> =
  { ok: true; value: Answers[K] } | { ok: false; problem: Problem | null; signedOut?: boolean };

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
