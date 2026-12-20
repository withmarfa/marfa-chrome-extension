import type { Reply, Request } from './messages';
import { ProblemError } from './problems';
import { SignedOutError } from './session';

/** What Chrome says about who sent a message, as far as the worker reads it. */
export interface Sender {
  id?: string;
  url?: string;
  tab?: unknown;
}

export interface RouterDeps {
  answer: (request: Request) => Promise<unknown>;
  /** Settles once the tokens are out of content scripts' reach; nothing is answered before. */
  ready: Promise<void>;
  extension: { id: string; origin: string };
}

/**
 * Content scripts get messages of their own, none of which signs in, disconnects or hands out a token.
 * The extension has none yet; `AGENTS.md` says how to add one.
 */
const FROM_CONTENT_SCRIPTS: ReadonlySet<string> = new Set();

function senderOf(sender: Sender, extension: RouterDeps['extension']): 'page' | 'content' | null {
  if (sender.id !== extension.id) return null;
  if (sender.url?.startsWith(extension.origin)) return 'page';
  return sender.tab ? 'content' : null;
}

/** The worker's `runtime.onMessage` listener. */
export function listener({ answer, ready, extension }: RouterDeps) {
  return (message: unknown, sender: Sender, sendResponse: (reply: unknown) => void): boolean => {
    const from = senderOf(sender, extension);
    const request = message as Request;
    if (from === null) return false;
    if (from === 'content' && !FROM_CONTENT_SCRIPTS.has(request.kind)) return false;
    ready
      .then(() => answer(request))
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
