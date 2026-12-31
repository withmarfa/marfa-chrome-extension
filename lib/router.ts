import type { Reply, Request } from './messages';
import { ProblemError } from './problems';
import { SignedOutError } from './session';

/** What Chrome says about who sent a message, as far as the worker reads it. */
export interface Sender {
  id?: string;
  url?: string;
  frameId?: number;
  documentId?: string;
  tab?: { id?: number; url?: string };
}

/** The tab a content script's message came from, and the page it is in, as Chrome gives them. */
export interface FromTab {
  tabId: number;
  url: string;
  /** Chrome's ID for the document, which stays the same as the page navigates in place and changes when another loads. */
  document: string;
}

export interface RouterDeps {
  /** `tab` is set only for a content script's message. */
  answer: (request: Request, tab?: FromTab) => Promise<unknown>;
  /** Settles once the tokens are out of content scripts' reach; nothing is answered before. */
  ready: Promise<void>;
  extension: { id: string; origin: string };
}

/**
 * Content scripts get messages of their own, none of which signs in, disconnects or hands out a token: each is about
 * the highlights of the page the script is in. `AGENTS.md` says what a new one must hold to.
 */
const FROM_CONTENT_SCRIPTS: ReadonlySet<string> = new Set([
  'page-highlights',
  'add-highlight',
  'change-highlight',
  'delete-highlight',
] satisfies Request['kind'][]);

/** The extension's own page, a content script in a tab's top frame on a web page, or no one to answer. */
function senderOf(
  sender: Sender,
  extension: RouterDeps['extension'],
): { from: 'page' } | { from: 'content'; tab: FromTab } | null {
  if (sender.id !== extension.id) return null;
  if (sender.url?.startsWith(extension.origin)) return { from: 'page' };
  const tabId = sender.tab?.id;
  // `sender.url` stays the address the page loaded at after `history.pushState`; the tab's is the one it shows.
  const url = sender.tab?.url ?? sender.url;
  const document = sender.documentId;
  if (sender.frameId !== 0 || typeof tabId !== 'number') return null;
  if (url === undefined || document === undefined) return null;
  if (!/^https?:/i.test(url) || !sameOrigin(url, sender.url)) return null;
  return { from: 'content', tab: { tabId, url, document } };
}

function sameOrigin(one: string, other: string | undefined): boolean {
  return (
    other !== undefined &&
    URL.canParse(one) &&
    URL.canParse(other) &&
    new URL(one).origin === new URL(other).origin
  );
}

/** The worker's `runtime.onMessage` listener. */
export function listener({ answer, ready, extension }: RouterDeps) {
  return (message: unknown, sender: Sender, sendResponse: (reply: unknown) => void): boolean => {
    const from = senderOf(sender, extension);
    if (from === null || typeof message !== 'object' || message === null) return false;
    const request = message as Request;
    if (from.from === 'content' && !FROM_CONTENT_SCRIPTS.has(request.kind)) return false;
    ready
      .then(() => answer(request, from.from === 'content' ? from.tab : undefined))
      .then(
        (value) => {
          sendResponse({ ok: true, value });
        },
        (error: unknown) => {
          sendResponse({
            ok: false,
            problem: error instanceof ProblemError ? error.problem : null,
            signedOut: error instanceof SignedOutError,
          } satisfies Reply<Request['kind']>);
        },
      );
    return true;
  };
}
