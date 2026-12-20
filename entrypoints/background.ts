import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { originPattern } from '../lib/address';
import { canReadPage, readPage } from '../lib/page-read';
import { listener } from '../lib/router';
import { Session } from '../lib/session';
import { answerer } from '../lib/worker';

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

  browser.runtime.onMessage.addListener(
    listener({
      answer: answerer(session, {
        sync: browser.storage.sync,
        readPage: async (tabId) => {
          const tab = await browser.tabs.get(tabId);
          if (!canReadPage(tab.url)) return { readable: false };
          return readPage(tabId, {
            execute: async (target, file) => {
              const [frame] = await browser.scripting.executeScript({
                target: { tabId: target },
                files: [file],
              });
              return frame?.result;
            },
          });
        },
      }),
      ready,
      extension: { id: browser.runtime.id, origin: browser.runtime.getURL('/') },
    }),
  );
});
