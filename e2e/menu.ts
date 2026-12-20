// Saves from the right-click menu through the built extension, into a real Marfa, from Chromium: the items each
// setting registers, Save Page with the popup's draft, Save Link, Save Image by each way the worker gets an image's
// bytes, and the pill each click draws. Run `pnpm build`, then `pnpm test:e2e:menu` with the same settings as
// `pnpm test:e2e` (e2e/README.md).
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { components } from '@withmarfa/client';
import type { BrowserContext, Page, Worker } from 'playwright';
import type { browser } from 'wxt/browser';
import type { Answers, Reply, Request } from '../lib/messages.ts';
import {
  approve,
  check,
  EXTENSION_ID,
  extensionCopy,
  launch,
  listen,
  MARFA,
  openPage,
  portOf,
  report,
  workerOf,
} from './browser.ts';

declare const chrome: typeof browser;

type Item = components['schemas']['Item'];
type Node = { nodeName: string; nodeValue: string; children?: Node[]; shadowRoots?: Node[] };

const SHOTS = process.env.MARFA_E2E_SCREENSHOTS ?? null;
const ITEMS = ['marfa-for-chrome', 'save-link', 'save-image', 'save-page'];
// A 1×1 PNG.
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
  'base64',
);
const PARAGRAPHS = Array.from(
  { length: 12 },
  (_, at) =>
    `<p>Paragraph ${String(at + 1)} of the story. The river ran high that spring, and the town met at the bridge ` +
    'each evening to watch the water and talk about what the summer would bring to the valley and its farms.</p>',
).join('\n');

const root = await mkdtemp(join(tmpdir(), 'marfa-chrome-e2e-menu-'));
// Another site that lets only the page read its image: the extension has no access to it until all sites are allowed.
const corsFrom: string[] = [];
const cors = await listen((request, response) => {
  corsFrom.push(request.headers.origin ?? '');
  const origin = request.headers.origin ?? '';
  response
    .writeHead(200, {
      'Content-Type': 'image/png',
      ...(origin.startsWith('http://127.0.0.1:') ? { 'Access-Control-Allow-Origin': origin } : {}),
    })
    .end(PIXEL);
});
// Another site that lets nobody read its image.
const closedFrom: string[] = [];
const closed = await listen((request, response) => {
  closedFrom.push(request.headers.origin ?? '(none)');
  response.writeHead(200, { 'Content-Type': 'image/png' }).end(PIXEL);
});
const CORS_IMAGE = `http://localhost:${String(portOf(cors))}/cors.png`;
const CLOSED_IMAGE = `http://localhost:${String(portOf(closed))}/closed.png`;
// Set while a save of `/slow.png` should take long enough to click it again.
let slowImage = false;
const site = await listen((request, response) => {
  const path = new URL(request.url ?? '/', 'http://x').pathname;
  if (path === '/pixel.png') {
    response.writeHead(200, { 'Content-Type': 'image/png' }).end(PIXEL);
  } else if (path === '/slow.png') {
    setTimeout(
      () => response.writeHead(200, { 'Content-Type': 'image/png' }).end(PIXEL),
      slowImage ? 2_000 : 0,
    );
  } else {
    response.writeHead(200, { 'Content-Type': 'text/html' }).end(`<!doctype html>
<html lang="en"><head><title>The river in spring</title>
<meta name="author" content="Ada Lovelace">
<style>body { font: 16px/1.5 Georgia, serif; max-width: 640px; margin: 140px auto 40px; }
img { width: 96px; height: 96px; image-rendering: pixelated; margin-right: 24px; }</style>
</head><body><article><h1>The river in spring</h1>
<p>Read <a id="next" href="/next">the
    next   story</a> after this one.</p>
<p><img id="same" src="/pixel.png" alt="A red dot"><img id="cors" src="${CORS_IMAGE}" alt="">
<img id="closed" src="${CLOSED_IMAGE}" alt=""><img id="slow" src="/slow.png" alt="A slow dot"></p>
${PARAGRAPHS}</article></body></html>`);
  }
});
const SITE = `http://127.0.0.1:${String(portOf(site))}`;
let context: BrowserContext | undefined;

async function value<R extends Request>(page: Page, request: R): Promise<Answers[R['kind']]> {
  const reply = await page.evaluate(
    (request) => chrome.runtime.sendMessage<unknown, Reply<R['kind']>>(request),
    request,
  );
  if (reply.ok) return reply.value;
  throw new Error(`${request.kind}: ${JSON.stringify(reply)}`);
}

async function itemOf(worker: Worker, id: string): Promise<Item> {
  return worker.evaluate(
    async ({ marfa, id }) => {
      const { tokens } = await chrome.storage.local.get<{ tokens: { accessToken: string } }>(
        'tokens',
      );
      const response = await fetch(`${marfa}/items/${id}`, {
        headers: { Authorization: `Bearer ${tokens.accessToken}` },
      });
      return ((await response.json()) as { item: Item }).item;
    },
    { marfa: MARFA, id },
  );
}

/** Notes the ID of each item the worker posts to Marfa, and each toolbar icon it sets. */
async function watch(worker: Worker): Promise<void> {
  await worker.evaluate((marfa) => {
    const scope = globalThis as unknown as { made: string[]; icons: unknown[] };
    scope.made = [];
    scope.icons = [];
    const original = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      const request = input instanceof Request ? input.clone() : new Request(input, init);
      if (request.method === 'POST' && request.url === `${marfa}/items`) {
        const body = (await request.json()) as { id: string };
        scope.made.push(body.id);
      }
      return original(input, init);
    };
    const setIcon = chrome.action.setIcon.bind(chrome.action);
    chrome.action.setIcon = (details) => {
      scope.icons.push(details);
      return setIcon(details);
    };
  }, MARFA);
}

const made = (worker: Worker) =>
  worker.evaluate(() => (globalThis as unknown as { made: string[] }).made.slice());

async function registered(worker: Worker): Promise<string[]> {
  return worker.evaluate(async (ids) => {
    const found: string[] = [];
    for (const id of ids) {
      if (
        await chrome.contextMenus.update(id, {}).then(
          () => true,
          () => false,
        )
      )
        found.push(id);
    }
    return found;
  }, ITEMS);
}

async function registeredBecomes(worker: Worker, wanted: string[]): Promise<string[]> {
  let found: string[] = [];
  for (let waited = 0; waited < 5_000; waited += 100) {
    found = await registered(worker);
    if (found.join() === wanted.join()) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return found;
}

async function setKind(worker: Worker, kind: string, enabled: boolean): Promise<void> {
  await worker.evaluate(
    async ({ key, enabled }) => {
      const stored = (await chrome.storage.sync.get(key))[key] as object | undefined;
      await chrome.storage.sync.set({ [key]: { ...stored, enabled } });
    },
    { key: `kind.${kind}`, enabled },
  );
}

/** Clicks a menu item in the worker, as Chrome does once the owner chooses it. */
async function click(worker: Worker, tabId: number, info: Record<string, unknown>): Promise<void> {
  await worker.evaluate(
    async ({ tabId, info }) => {
      const tab = await chrome.tabs.get(tabId);
      const event = chrome.contextMenus.onClicked as unknown as {
        dispatch: (info: unknown, tab: unknown) => void;
      };
      event.dispatch({ editable: false, frameId: 0, pageUrl: tab.url, ...info }, tab);
    },
    { tabId, info },
  );
}

/** The pill is the extension's only element on `html` itself. */
const PILL = ':root > div';

/** The pill's words, read through its closed shadow root, once it is drawn. */
async function readPill(page: Page): Promise<string | null> {
  const host = page.locator(PILL);
  if (
    !(await host.waitFor({ state: 'attached', timeout: 15_000 }).then(
      () => true,
      () => false,
    ))
  ) {
    return null;
  }
  const cdp = await page.context().newCDPSession(page);
  const { root } = (await cdp.send('DOM.getDocument', { depth: -1, pierce: true })) as {
    root: Node;
  };
  await cdp.detach();
  const find = (node: Node): Node | null => {
    if (node.nodeName === 'DIV' && (node.shadowRoots?.length ?? 0) > 0) return node;
    for (const child of [...(node.children ?? []), ...(node.shadowRoots ?? [])]) {
      const found = find(child);
      if (found) return found;
    }
    return null;
  };
  const words: string[] = [];
  const read = (node: Node) => {
    if (node.nodeName === 'STYLE') return;
    if (node.nodeName === '#text' && node.nodeValue.trim()) words.push(node.nodeValue.trim());
    for (const child of [...(node.children ?? []), ...(node.shadowRoots ?? [])]) read(child);
  };
  const found = find(root);
  if (found) read(found);
  return words.join(' / ');
}

/** The pill's words once the save is done, after any Saving…. */
async function pill(page: Page): Promise<string | null> {
  const until = Date.now() + 15_000;
  let words = await readPill(page);
  while (words === 'Saving…' && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    words = await readPill(page);
  }
  return words;
}

async function clearPill(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.querySelector(':root > div')?.remove();
  });
}

/** Where the pill sits against the element the click was on: `above`, `below` or `apart`. */
async function placement(page: Page, selector: string): Promise<string> {
  return page.evaluate((selector) => {
    const pill = document.querySelector(':root > div')?.getBoundingClientRect();
    const target = document.querySelector(selector)?.getBoundingClientRect();
    if (!pill || !target) return 'apart';
    const centered = Math.abs(pill.left + pill.width / 2 - (target.left + target.width / 2)) < 2;
    if (centered && pill.bottom <= target.top && target.top - pill.bottom < 12) return 'above';
    if (centered && pill.top >= target.bottom && pill.top - target.bottom < 12) return 'below';
    return 'apart';
  }, selector);
}

async function shoot(page: Page, name: string, selector: string): Promise<void> {
  if (SHOTS === null) return;
  const box = await page.evaluate((selector) => {
    const rects = [
      document.querySelector(':root > div')?.getBoundingClientRect(),
      document.querySelector(selector)?.getBoundingClientRect(),
    ].filter((rect) => rect !== undefined);
    const left = Math.min(...rects.map((rect) => rect.left));
    const top = Math.min(...rects.map((rect) => rect.top));
    const right = Math.max(...rects.map((rect) => rect.right));
    const bottom = Math.max(...rects.map((rect) => rect.bottom));
    return { left, top, right, bottom };
  }, selector);
  await page.screenshot({
    path: join(SHOTS, `${name}.png`),
    clip: {
      x: Math.max(0, box.left - 120),
      y: Math.max(0, box.top - 40),
      width: box.right - box.left + 240,
      height: box.bottom - box.top + 80,
    },
  });
}

async function storyTab(context: BrowserContext): Promise<{ page: Page; tabId: number }> {
  const page = await context.newPage();
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.goto(`${SITE}/story`);
  const opener = await openPage(context, 'settings.html');
  const tabId = await opener.evaluate(async () => {
    const tabs = await chrome.tabs.query({});
    return tabs.find((each) => each.url?.includes('/story'))?.id ?? -1;
  });
  await opener.close();
  return { page, tabId };
}

async function extension(allSites: boolean): Promise<string> {
  return extensionCopy(join(root, 'extension'), [
    `${MARFA}/*`,
    'http://127.0.0.1/*',
    ...(allSites ? ['<all_urls>'] : []),
  ]);
}

const binned: string[] = [];

try {
  context = await launch(join(root, 'profile'), await extension(false));
  let worker = await workerOf(context);

  check(
    'with every kind on, the menu holds Save Link, Save Image and Save Page',
    (await registeredBecomes(worker, ITEMS)).join() === ITEMS.join(),
  );
  await setKind(worker, 'link', false);
  check(
    'turning Link off takes Save Link away',
    (await registeredBecomes(worker, ['marfa-for-chrome', 'save-image', 'save-page'])).join() ===
      'marfa-for-chrome,save-image,save-page',
  );
  await setKind(worker, 'image', false);
  check(
    'turning Image off as well leaves Save Page alone',
    (await registeredBecomes(worker, ['marfa-for-chrome', 'save-page'])).join() ===
      'marfa-for-chrome,save-page',
  );
  await setKind(worker, 'page', false);
  check(
    'Save Page stays, since Page is always on',
    (await registeredBecomes(worker, ['marfa-for-chrome', 'save-page'])).join() ===
      'marfa-for-chrome,save-page',
  );
  await setKind(worker, 'link', true);
  await setKind(worker, 'image', true);
  check(
    'turning them on again brings the items back',
    (await registeredBecomes(worker, ITEMS)).join() === ITEMS.join(),
  );

  const commands = await worker.evaluate(async () => ({
    listed: (await chrome.commands.getAll()).map(
      (each) => `${each.name ?? ''} ${each.shortcut ?? ''}`,
    ),
    declared: Object.keys(chrome.runtime.getManifest().commands ?? {}),
  }));
  console.log(`  commands: ${commands.listed.join('; ')}`);
  check(
    'Chrome lists every keyboard command the manifest declares',
    commands.declared.every((name) => commands.listed.some((each) => each.startsWith(`${name} `))),
    JSON.stringify(commands),
  );

  let { page, tabId } = await storyTab(context);
  await click(worker, tabId, { menuItemId: 'save-page' });
  check(
    'Save Page before connecting shows a problem',
    (await pill(page))?.startsWith('Not connected to a Marfa') === true,
  );
  await clearPill(page);

  const connect = await openPage(context, 'connect.html');
  await connect.locator('#connect:not([hidden])').waitFor();
  await connect.fill('#address', new URL(MARFA).host);
  await approve(context, () => connect.click('#connect button[type=submit]'));
  await connect.locator('#connected:not([hidden])').waitFor({ timeout: 20_000 });
  await connect.close();
  check('connects to Marfa', true);
  await watch(worker);

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${EXTENSION_ID}/popup.html?tab=${String(tabId)}`);
  await popup.locator('[data-action="save"]:not([hidden]):not([disabled])').waitFor();
  await popup.fill('[data-note]', 'Read on the train');
  let draftId: string | null = null;
  for (let waited = 0; waited < 5_000 && draftId === null; waited += 100) {
    draftId = await worker.evaluate(
      async (key) => {
        const kept = (await chrome.storage.session.get(key))[key] as
          { draft: { id: string; note: string } } | undefined;
        return kept?.draft.note === 'Read on the train' ? kept.draft.id : null;
      },
      `draft.${String(tabId)}`,
    );
    if (draftId === null) await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await popup.close();
  check('the popup keeps a draft for the tab', draftId !== null);

  await page.mouse.move(640, 600);
  await click(worker, tabId, { menuItemId: 'save-page' });
  check('Save Page shows Saved', (await pill(page)) === 'Saved');
  const pageItem = await itemOf(worker, draftId ?? '');
  binned.push(pageItem.id);
  check(
    'Save Page saves one item with the popup draft’s ID and note',
    (await made(worker)).join() === draftId &&
      pageItem.properties.url === `${SITE}/story` &&
      JSON.stringify(pageItem).includes('Read on the train'),
    JSON.stringify(pageItem).slice(0, 300),
  );
  check(
    'Save Page drops the draft',
    (await worker.evaluate(
      async (key) => (await chrome.storage.session.get(key))[key] ?? null,
      `draft.${String(tabId)}`,
    )) === null,
  );
  const icons = await worker.evaluate(
    () => (globalThis as unknown as { icons: { tabId?: number; path?: unknown }[] }).icons,
  );
  check(
    'Save Page sets the toolbar tick for the tab',
    icons.some(
      (each) => each.tabId === tabId && JSON.stringify(each.path).includes('/icon/saved/'),
    ),
    JSON.stringify(icons),
  );
  await clearPill(page);

  await page.hover('#next');
  await click(worker, tabId, { menuItemId: 'save-link', linkUrl: `${SITE}/next` });
  check('Save Link shows Saved', (await pill(page)) === 'Saved');
  check('the pill sits above the link', (await placement(page, '#next')) === 'above');
  await shoot(page, '16-menu-pill-saved-light', '#next');
  const linkId = (await made(worker)).at(-1) ?? '';
  binned.push(linkId);
  const link = await itemOf(worker, linkId);
  check(
    'Save Link saves the link with its words as the title',
    link.properties.url === `${SITE}/next` && JSON.stringify(link).includes('"the next story"'),
    JSON.stringify(link).slice(0, 300),
  );
  await clearPill(page);

  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.hover('#same');
  let before = (await made(worker)).length;
  await click(worker, tabId, {
    menuItemId: 'save-image',
    mediaType: 'image',
    srcUrl: `${SITE}/pixel.png`,
  });
  check('Save Image on the page’s own site shows Saved', (await pill(page)) === 'Saved');
  check('the pill sits above the image', (await placement(page, '#same')) === 'above');
  await shoot(page, '19-menu-pill-saved-dark', '#same');
  let images = (await made(worker)).slice(before);
  binned.push(...images);
  const same = await itemOf(worker, images[0] ?? '');
  check(
    'Save Image saves the image from the page’s own site, with its alt text',
    same.type === 'core.file.image' &&
      same.properties.url === `${SITE}/pixel.png` &&
      JSON.stringify(same).includes('A red dot'),
    JSON.stringify(same).slice(0, 300),
  );
  await clearPill(page);
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });

  await page.hover('#slow');
  before = (await made(worker)).length;
  slowImage = true;
  const slow = { menuItemId: 'save-image', mediaType: 'image', srcUrl: `${SITE}/slow.png` };
  await click(worker, tabId, slow);
  check('Save Image shows Saving… while it gets the image', (await readPill(page)) === 'Saving…');
  check('Saving… sits above the image', (await placement(page, '#slow')) === 'above');
  await click(worker, tabId, slow);
  check('then Saved, in the same place', (await pill(page)) === 'Saved');
  check('Saved sits above the image', (await placement(page, '#slow')) === 'above');
  slowImage = false;
  images = (await made(worker)).slice(before);
  binned.push(...images);
  check(
    'Save Image again while the first saves makes nothing more',
    images.length === 1,
    JSON.stringify(images),
  );
  await clearPill(page);

  await page.hover('#cors');
  before = (await made(worker)).length;
  corsFrom.length = 0;
  await click(worker, tabId, { menuItemId: 'save-image', mediaType: 'image', srcUrl: CORS_IMAGE });
  check(
    'Save Image from a site that lets the page read it shows Saved',
    (await pill(page)) === 'Saved',
  );
  images = (await made(worker)).slice(before);
  binned.push(...images);
  check(
    'that image came from inside the page, after the worker was refused',
    images.length === 1 &&
      corsFrom.includes(`chrome-extension://${EXTENSION_ID}`) &&
      corsFrom.includes(SITE),
    JSON.stringify({ images, corsFrom }),
  );
  await clearPill(page);

  await page.hover('#closed');
  before = (await made(worker)).length;
  await click(worker, tabId, {
    menuItemId: 'save-image',
    mediaType: 'image',
    srcUrl: CLOSED_IMAGE,
  });
  const refused = await pill(page);
  check(
    'Save Image from a site that lets nobody read it says so, and how to allow it',
    refused ===
      'Can’t get this image / To save images from other sites, allow access to all sites in Settings.',
    refused ?? 'no pill',
  );
  await shoot(page, '16-menu-pill-problem-light', '#closed');
  check('and saves nothing', (await made(worker)).length === before);
  await clearPill(page);

  await context.close();
  context = await launch(join(root, 'profile'), await extension(true));
  worker = await workerOf(context);
  check(
    'the menu is there again after Chrome restarts',
    (await registeredBecomes(worker, ITEMS)).join() === ITEMS.join(),
  );
  await watch(worker);
  ({ page, tabId } = await storyTab(context));
  await page.hover('#closed');
  closedFrom.length = 0;
  await click(worker, tabId, {
    menuItemId: 'save-image',
    mediaType: 'image',
    srcUrl: CLOSED_IMAGE,
  });
  check('with all sites allowed, that image saves', (await pill(page)) === 'Saved');
  images = await made(worker);
  binned.push(...images);
  check(
    'and the worker fetched it itself, with no Origin since it may reach the site',
    images.length === 1 && closedFrom.includes('(none)') && !closedFrom.includes(SITE),
    JSON.stringify({ images, closedFrom }),
  );

  const pages = await openPage(context, 'settings.html');
  for (const id of binned) {
    await value(pages, { kind: 'bin', tabId, address: `${SITE}/story`, id });
  }
  await pages.click('[data-action="disconnect"]');
  await pages.locator('[data-note]:not(:empty)').waitFor();
  const note = await pages.locator('[data-note]').innerText();
  check('Disconnect revokes the app at Marfa', note.startsWith('Disconnected. Your Marfa'), note);
} finally {
  await context?.close();
  site.close();
  cors.close();
  closed.close();
  await rm(root, { recursive: true, force: true });
}

report();
