import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { originPattern } from '../lib/address';
import type { Answers, Request } from '../lib/messages';
import { listener } from '../lib/router';
import { Session } from '../lib/session';

export default defineBackground(() => {
  // Content scripts can read `storage.local` unless told otherwise; Chrome keeps the level across restarts.
  const ready = browser.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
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
      case 'change-address':
        await session.disconnect({ forgetAddress: true });
        return null;
    }
  }

  browser.runtime.onMessage.addListener(
    listener({
      answer,
      ready,
      extension: { id: browser.runtime.id, origin: browser.runtime.getURL('/') },
    }),
  );
});
