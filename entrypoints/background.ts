import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { originPattern } from '../lib/address';
import { Drafts, pageOf } from '../lib/draft';
import { iconPath, TabIcons } from '../lib/icon';
import { MOST_IMAGE_BYTES } from '../lib/image';
import { keptAlive } from '../lib/keep-alive';
import type { Features } from '../lib/lookup';
import { Menu, menuChanged } from '../lib/menu';
import { onHighlightCommand, onMenuClick, type MenuClickDeps } from '../lib/menu-save';
import { fetchInPage, fetchPageResource, mayFetchInPage } from '../lib/page-fetch';
import { canReadPage, readPage } from '../lib/page-read';
import type { ToHighlighter } from '../lib/messages';
import { drawPill, findTarget } from '../lib/pill';
import {
  HIGHLIGHTER_ID,
  HIGHLIGHTER_SCRIPT,
  Registration,
  wantsOnPages,
  WEB_PAGES,
} from '../lib/registration';
import { listener, type FromTab } from '../lib/router';
import { Session } from '../lib/session';
import { loadOnPage, loadSettings, ON_PAGE_KEYS } from '../lib/settings';
import { ShownPages } from '../lib/shown-pages';
import { unknownTypesIn } from '../lib/types-used';
import { uuidv7 } from '../lib/uuid';
import { answerer, iconFor } from '../lib/worker';
import { WrittenText } from '../lib/written';

const ALL_SITES = { origins: ['<all_urls>'] };

export default defineBackground(() => {
  // Content scripts can read `storage.local` and `storage.sync` unless told otherwise; Chrome keeps the level across
  // restarts. `storage.session` is closed to them already.
  const ready = Promise.all(
    [browser.storage.local, browser.storage.sync].map((area) =>
      area.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }),
    ),
  ).then(() => undefined);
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
  const shownPages = new ShownPages(browser.storage.session);

  const tell = (tabId: number, message: ToHighlighter) =>
    browser.tabs.sendMessage(tabId, message, { frameId: 0 });
  /** Asked by its ID, a document that navigated in place answers, and one that another replaced can't. */
  const navigated = async (tabId: number) => {
    const message: ToHighlighter = { kind: 'marfa-for-chrome.navigated' };
    const documentId = await shownPages.documentIn(tabId);
    if (documentId !== undefined) {
      try {
        await browser.tabs.sendMessage(tabId, message, { documentId });
        return;
      } catch {
        await shownPages.drop(tabId, documentId);
      }
    }
    await tell(tabId, message).catch(() => undefined);
  };
  const runHighlighter = (tabId: number) =>
    browser.scripting.executeScript({ target: { tabId }, files: [HIGHLIGHTER_SCRIPT] });
  const registration = new Registration({
    switches: async () => {
      const [allSites, onPage] = await Promise.all([
        browser.permissions.contains(ALL_SITES),
        loadOnPage(sync),
      ]);
      return { allSites, ...onPage };
    },
    registered: async () =>
      (await browser.scripting.getRegisteredContentScripts({ ids: [HIGHLIGHTER_ID] })).length > 0,
    register: () =>
      browser.scripting.registerContentScripts([
        {
          id: HIGHLIGHTER_ID,
          js: [HIGHLIGHTER_SCRIPT],
          matches: WEB_PAGES,
          runAt: 'document_idle',
          allFrames: false,
          persistAcrossSessions: true,
        },
      ]),
    unregister: () => browser.scripting.unregisterContentScripts({ ids: [HIGHLIGHTER_ID] }),
    injectOpen: async () => {
      const tabs = await browser.tabs.query({ url: WEB_PAGES });
      await Promise.all(
        tabs.map(async (tab) => {
          if (tab.id !== undefined && !tab.incognito && canReadPage(tab.url)) {
            await runHighlighter(tab.id).catch(() => undefined);
          }
        }),
      );
    },
  });
  const keepRegistration = (options?: { injectOpen: boolean }) => {
    void registration.keep(options).catch(() => undefined);
  };
  keepRegistration();
  browser.runtime.onInstalled.addListener(() => {
    keepRegistration({ injectOpen: true });
  });
  browser.permissions.onAdded.addListener(() => {
    keepRegistration();
  });
  browser.permissions.onRemoved.addListener(() => {
    keepRegistration();
  });
  /** Every tab, since a highlighter run under `activeTab` is in a tab `tabs.query` can't match by address. */
  const tellSettings = async () => {
    const [settings, tabs] = await Promise.all([loadOnPage(sync), browser.tabs.query({})]);
    await Promise.all(
      tabs.map(async (tab) => {
        if (tab.id === undefined) return;
        await tell(tab.id, { kind: 'marfa-for-chrome.settings', settings }).catch(() => undefined);
      }),
    );
  };
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && Object.keys(changes).some((key) => ON_PAGE_KEYS.includes(key))) {
      keepRegistration();
      void tellSettings().catch(() => undefined);
    }
  });
  /** Under `activeTab` alone, the highlighter runs in a tab only once a click, the menu or ⌃⇧H lets it. */
  const paint = async (tabId: number) => {
    try {
      await tell(tabId, { kind: 'marfa-for-chrome.refresh' });
      return;
    } catch {
      // No highlighter in the tab yet.
    }
    try {
      const tab = await browser.tabs.get(tabId);
      if (!canReadPage(tab.url) || !wantsOnPages(await loadOnPage(sync))) return;
      await runHighlighter(tabId);
      // In an Incognito tab the script waits to be asked.
      if (tab.incognito) await tell(tabId, { kind: 'marfa-for-chrome.refresh' });
    } catch {
      // A page the extension can't script stays as it is.
    }
  };

  const paintSamePage = async (from: FromTab) => {
    const page = pageOf(from.url);
    const tabs = await browser.tabs.query({ url: WEB_PAGES }).catch(() => []);
    await Promise.all(
      tabs.map(async (tab) => {
        if (tab.id === undefined || tab.id === from.tabId || tab.url === undefined) return;
        if (tab.incognito) return;
        if (pageOf(tab.url) !== page) return;
        await tell(tab.id, { kind: 'marfa-for-chrome.refresh' }).catch(() => undefined);
      }),
    );
  };

  browser.tabs.onUpdated.addListener((tabId, change, tab) => {
    if (change.url !== undefined) {
      void drafts.navigated(tabId, change.url);
      void navigated(tabId);
    }
    if (change.status === 'loading' || change.url !== undefined) void icons.navigated(tabId);
    if (change.status === 'complete') icons.visit(tabId, tab);
  });
  browser.tabs.onActivated.addListener(({ tabId }) => {
    browser.tabs.get(tabId).then(
      (tab) => {
        icons.visit(tabId, tab);
      },
      () => undefined,
    );
  });
  browser.tabs.onRemoved.addListener((tabId) => {
    icons.closed(tabId);
    void drafts.drop(tabId);
    void shownPages.drop(tabId);
  });

  const answer = answerer(session, {
    sync,
    features,
    unknownTypes,
    written: new WrittenText(browser.storage.local),
    shownPages,
    showIcon: (tabId, address, state) => icons.show(tabId, address, state),
    paint,
    paintSamePage,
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
    readPage: async (tabId, parts) => {
      const tab = await browser.tabs.get(tabId);
      if (!canReadPage(tab.url)) return { readable: false };
      return readPage(tabId, {
        ...parts,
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
  const ping = () => browser.runtime.getPlatformInfo();
  browser.runtime.onMessage.addListener(
    listener({
      answer: (request, tab) => keptAlive(() => answer(request, tab), ping),
      ready,
      extension: { id: browser.runtime.id, origin: browser.runtime.getURL('/') },
    }),
  );

  const menu = new Menu(
    {
      removeAll: () => browser.contextMenus.removeAll(),
      create: (item) =>
        new Promise((resolve, reject) => {
          browser.contextMenus.create(item, () => {
            const error = browser.runtime.lastError;
            if (error) reject(new Error(error.message));
            else resolve();
          });
        }),
    },
    () => loadSettings(sync),
  );
  void menu.build().catch(() => undefined);
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && menuChanged(Object.keys(changes))) {
      void menu.build().catch(() => undefined);
    }
  });
  const clicks: MenuClickDeps = {
    answer,
    readPage: (tabId, parts) => answer({ kind: 'page-values', tabId, ...parts }),
    drafts,
    settings: () => loadSettings(sync),
    newId: uuidv7,
    saving: new Set<string>(),
    find: async (click, id) => {
      const named = click.kind === 'link' || click.kind === 'image' ? click.address : null;
      const [frame] = await browser.scripting.executeScript({
        target: { tabId: click.tabId, frameIds: [click.frameId] },
        func: findTarget,
        args: [click.kind, named, id],
      });
      return frame?.result ?? null;
    },
    pill: async (click, view, id) => {
      const draw = (frameId: number) =>
        browser.scripting.executeScript({
          target: { tabId: click.tabId, frameIds: [frameId] },
          func: drawPill,
          args: [view, id],
        });
      // A frame from another site is out of `activeTab`'s reach; the top frame is not.
      await draw(click.frameId).catch(() => (click.frameId === 0 ? undefined : draw(0)));
    },
  };
  browser.contextMenus.onClicked.addListener((info, tab) => {
    void ready.then(() => keptAlive(() => onMenuClick(info, tab, clicks), ping));
  });
  browser.commands.onCommand.addListener((command, tab) => {
    if (command !== 'highlight-selection') return;
    void ready.then(() => keptAlive(() => onHighlightCommand(tab, clicks), ping));
  });
});
