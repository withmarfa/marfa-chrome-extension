import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { originPattern } from '../lib/address';
import { Drafts } from '../lib/draft';
import { iconPath, TabIcons } from '../lib/icon';
import { MOST_IMAGE_BYTES } from '../lib/image';
import { keptAlive } from '../lib/keep-alive';
import type { Features } from '../lib/lookup';
import { fetchInPage, fetchPageResource, mayFetchInPage } from '../lib/page-fetch';
import { canReadPage, readPage } from '../lib/page-read';
import { listener } from '../lib/router';
import { Session } from '../lib/session';
import { unknownTypesIn } from '../lib/types-used';
import { answerer, iconFor } from '../lib/worker';
import { WrittenText } from '../lib/written';

const ALL_SITES = { origins: ['<all_urls>'] };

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
  const sync = browser.storage.sync;
  const features: Features = new Map();
  const unknownTypes = unknownTypesIn(browser.storage.session);

  const icons = new TabIcons({
    setIcon: (tabId, state) => browser.action.setIcon({ tabId, path: iconPath(state) }),
    mayLookUp: async () =>
      (await browser.permissions.contains(ALL_SITES)) &&
      (await session.status()).state === 'connected',
    lookUp: (address) => iconFor(session, { sync, features, unknownTypes }, address),
  });
  const drafts = new Drafts(browser.storage.session);
  browser.tabs.onUpdated.addListener((tabId, change, tab) => {
    if (change.url !== undefined) void drafts.navigated(tabId, change.url);
    if (change.status === 'loading' || change.url !== undefined) void icons.navigated(tabId);
    if (change.status === 'complete') icons.visit(tabId, tab.url);
  });
  browser.tabs.onActivated.addListener(({ tabId }) => {
    browser.tabs.get(tabId).then(
      (tab) => {
        icons.visit(tabId, tab.url);
      },
      () => undefined,
    );
  });
  browser.tabs.onRemoved.addListener((tabId) => {
    icons.closed(tabId);
    void drafts.drop(tabId);
  });

  const answer = answerer(session, {
    sync,
    features,
    unknownTypes,
    written: new WrittenText(browser.storage.local),
    showIcon: (tabId, address, state) => icons.show(tabId, address, state),
    image: (tabId) => ({
      fetch: async (address) =>
        fetchPageResource(address, (await browser.tabs.get(tabId)).url ?? ''),
      inPage: async (address) => {
        const [frame] = await browser.scripting.executeScript({
          target: { tabId },
          func: fetchInPage,
          args: [address, MOST_IMAGE_BYTES],
        });
        return frame?.result ?? { failed: 'unavailable' };
      },
      mayReach: async (address) =>
        mayFetchInPage(address, (await browser.tabs.get(tabId)).url ?? ''),
      hasAccess: (address) =>
        browser.permissions.contains({ origins: [originPattern(new URL(address).origin)] }),
    }),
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
  });
  browser.runtime.onMessage.addListener(
    listener({
      answer: (request) =>
        keptAlive(
          () => answer(request),
          () => browser.runtime.getPlatformInfo(),
        ),
      ready,
      extension: { id: browser.runtime.id, origin: browser.runtime.getURL('/') },
    }),
  );
});
