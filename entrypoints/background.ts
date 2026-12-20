import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { originPattern } from '../lib/address';
import type { Answers, Reply, Request } from '../lib/messages';
import { ProblemError } from '../lib/problems';
import { Session, SignedOutError } from '../lib/session';

export default defineBackground(() => {
  const session = new Session({
    fetch: (input, init) => globalThis.fetch(input, init),
    local: browser.storage.local,
    pending: browser.storage.session,
    locks: navigator.locks,
    now: () => Date.now(),
    redirectUri: browser.identity.getRedirectURL(),
    hasAccess: (origin) => browser.permissions.contains({ origins: [originPattern(origin)] }),
  });

  async function answer(request: Request): Promise<Answers[Request['kind']]> {
    switch (request.kind) {
      case 'status':
        return session.status();
      case 'begin':
        return session.begin(request.begin);
      case 'finish':
        return session.finish(request.answer);
      case 'refresh-profile':
        await session.loadUsername();
        return session.status();
      case 'disconnect':
        return { confirmed: await session.disconnect() };
    }
  }

  browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!sender.url?.startsWith(browser.runtime.getURL('/'))) return false;
    answer(message as Request).then(
      (value) => {
        sendResponse({ ok: true, value } satisfies Reply<Request['kind']>);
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
  });
});
