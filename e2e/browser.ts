// What the end-to-end scripts share: the Marfa they run against, the built extension in Chromium, signing in on
// Marfa's own approval page, the popup, asking the worker as a page does, clicking the menu, and reading the pill.
import { cp, readFile, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { buffer } from 'node:stream/consumers';
import type { components } from '@withmarfa/client';
import { chromium, type BrowserContext, type Page, type Worker } from 'playwright';
import type { browser } from 'wxt/browser';
import type { Answers, Reply, Request } from '../lib/messages.ts';

declare const chrome: typeof browser;

type Item = components['schemas']['Item'];
type Node = { nodeName: string; nodeValue: string; children?: Node[]; shadowRoots?: Node[] };

export const EXTENSION_ID = 'mkcmhkdbkmdahgcomfagibpelcbfande';
const BUILT = new URL('../.output/chrome-mv3', import.meta.url).pathname;

function need(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} (e2e/README.md).`);
  return value;
}

export const MARFA = new URL(need('MARFA_E2E_URL')).origin;
export const USERNAME = need('MARFA_E2E_USERNAME');
const PASSWORD = need('MARFA_E2E_PASSWORD');
export const ADMIN_KEY = process.env.MARFA_E2E_ADMIN_KEY ?? null;

/** A request to Marfa with `MARFA_E2E_ADMIN_KEY`. */
export function admin(path: string, init: RequestInit = {}): Promise<Response> {
  if (ADMIN_KEY === null) throw new Error('Set MARFA_E2E_ADMIN_KEY (e2e/README.md).');
  return fetch(`${MARFA}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${ADMIN_KEY}`, 'Content-Type': 'application/json' },
  });
}

/** Removes items for good, as another device emptying the Bin would. */
export async function purge(ids: string[]): Promise<void> {
  for (const id of ids) {
    await admin(`/items/${id}`, { method: 'DELETE' });
    await admin(`/items/${id}/purge`, { method: 'POST' });
  }
}

/** Frame 23's Reading: an owner type with a URL field, which the extension can't write until the owner allows it. */
export async function registerReading(): Promise<boolean> {
  if ((await admin('/types/user.reading')).ok) return true;
  const response = await admin('/types', {
    method: 'POST',
    body: JSON.stringify({
      id: 'user.reading',
      label: 'Reading',
      description: 'Something to read later.',
      fields: { url: { type: 'url' }, title: { type: 'string' }, shelf: { type: 'string' } },
    }),
  });
  return response.ok;
}

let failed = 0;
export function check(name: string, ok: boolean, detail = ''): void {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail && !ok ? `: ${detail}` : ''}`);
}

/** Prints the outcome and sets the exit code. */
export function report(): void {
  console.log(failed === 0 ? 'ALL PASSED' : `${String(failed)} FAILED`);
  process.exitCode = failed === 0 ? 0 : 1;
}

export async function listen(handler: Parameters<typeof createServer>[1]): Promise<Server> {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server;
}

export const portOf = (server: Server) => (server.address() as AddressInfo).port;

// Chrome's own prompt for host access can't be answered in a test, so the copy under test is granted the
// test hosts at install, and `chrome.permissions.request` resolves at once, as it does once the owner allows.
export async function extensionCopy(
  folder: string,
  hosts: string[],
  contentScript?: { matches: string[]; code: string },
): Promise<string> {
  await cp(BUILT, folder, { recursive: true });
  const manifestPath = join(folder, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as Record<string, unknown>;
  manifest.host_permissions = hosts;
  if (contentScript) {
    manifest.content_scripts = [{ matches: contentScript.matches, js: ['probe.js'] }];
    await writeFile(join(folder, 'probe.js'), contentScript.code);
  }
  await writeFile(manifestPath, JSON.stringify(manifest));
  return folder;
}

export async function launch(
  profile: string,
  extension: string,
  args: string[] = [],
  ignoreDefaultArgs: string[] = [],
): Promise<BrowserContext> {
  return chromium.launchPersistentContext(profile, {
    ignoreDefaultArgs,
    channel: 'chromium',
    headless: process.env.MARFA_E2E_HEADED !== '1',
    viewport: { width: 1280, height: 715 },
    deviceScaleFactor: 2,
    // Without these, Chromium on macOS asks the login keychain for its storage key, which raises a prompt.
    args: [
      `--disable-extensions-except=${extension}`,
      `--load-extension=${extension}`,
      '--use-mock-keychain',
      '--password-store=basic',
      ...args,
    ],
  });
}

// A copy granted `hosts` at install and then asking for them only as optional, so they stay active as a grant
// at run time would. Chrome counts them as never granted at run time, though, so asking again for one that was
// removed would show a prompt, which a test can't answer.
export async function grantedThenOptional(
  folder: string,
  hosts: string[],
  args: string[] = [],
  ignoreDefaultArgs: string[] = [],
): Promise<BrowserContext> {
  const extension = await extensionCopy(join(folder, 'extension'), hosts);
  const profile = join(folder, 'profile');
  const installing = await launch(profile, extension, args);
  await workerOf(installing);
  await installing.close();
  const manifestPath = join(extension, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as Record<string, unknown>;
  delete manifest.host_permissions;
  await writeFile(manifestPath, JSON.stringify(manifest));
  const context = await launch(profile, extension, args, ignoreDefaultArgs);
  await workerOf(context);
  return context;
}

/**
 * A Marfa's old address on this computer. It passes each request on, and Marfa's answers name the address it signs in
 * at now. `asked` holds each request.
 */
export async function oldAddress(): Promise<{ server: Server; origin: string; asked: string[] }> {
  const asked: string[] = [];
  const server = await listen((request, response) => {
    const { method = '', url = '' } = request;
    asked.push(`${method} ${url}`);
    const headers = new Headers();
    for (const name of ['authorization', 'content-type'] as const) {
      const value = request.headers[name];
      if (value !== undefined) headers.set(name, value);
    }
    void buffer(request).then(async (sent) => {
      const body = sent.length > 0 ? new Uint8Array(sent) : null;
      const answer = await fetch(`${MARFA}${url}`, { method, headers, body });
      const contract = answer.headers.get('X-Marfa-Contract') ?? '';
      response
        .writeHead(answer.status, {
          'Content-Type': 'application/json',
          'X-Marfa-Contract': contract,
        })
        .end(await answer.text());
    });
  });
  return { server, origin: `http://127.0.0.1:${String(portOf(server))}`, asked };
}

/** Makes the connection one that was made at `origin`, before the Marfa moved to its address now. */
export async function connectedAt(
  worker: Worker,
  origin: string,
  status: 'connected' | 'lapsed',
): Promise<void> {
  await worker.evaluate(
    async ({ origin, status }) => {
      const { connection } = await chrome.storage.local.get<{
        connection: { server: Record<string, unknown> & { issuer: string } };
      }>('connection');
      const { server } = connection;
      const moved = Object.entries(server).map(([name, value]) => [
        name,
        typeof value === 'string' ? value.replace(server.issuer, origin) : value,
      ]);
      await chrome.storage.local.set({
        connection: { ...connection, server: Object.fromEntries(moved) as object, status },
      });
      if (status === 'lapsed') await chrome.storage.local.remove('tokens');
    },
    { origin, status },
  );
}

export async function workerOf(context: BrowserContext): Promise<Worker> {
  return context.serviceWorkers()[0] ?? context.waitForEvent('serviceworker');
}

export async function openPage(context: BrowserContext, path: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${EXTENSION_ID}/${path}`);
  return page;
}

/**
 * Signs the owner in on Marfa's page in the approval window, if it asks, and allows what it offers. Answers the
 * page's words, or `null` when Marfa approved without showing a page, as it does for an app it already holds.
 */
export async function approve(
  context: BrowserContext,
  start: () => Promise<unknown>,
  options: { mayPass?: boolean } = {},
): Promise<string | null> {
  const opened = context
    .waitForEvent('page', {
      predicate: (page) => page.url().startsWith(MARFA),
      timeout: options.mayPass ? 8_000 : 30_000,
    })
    .catch((error: unknown) => {
      if (options.mayPass) return null;
      throw error;
    });
  const started = start();
  const window = await opened;
  if (!window) {
    await started;
    return null;
  }
  await window.waitForLoadState();
  if (window.url().includes('/auth/sign-in')) {
    await window.fill('#username', USERNAME);
    await window.fill('#password', PASSWORD);
    await window.click('button[type=submit]');
  }
  const allow = window.locator('button[name=decision][value=approve]');
  await allow.waitFor({ timeout: 15_000 });
  const offered = (await window.locator('body').innerText()).replace(/\s+/g, ' ');
  await allow.click();
  await window.waitForEvent('close', { timeout: 15_000 });
  await started;
  return offered;
}

export async function value<R extends Request>(
  page: Page,
  request: R,
): Promise<Answers[R['kind']]> {
  const reply = await page.evaluate(
    (request) => chrome.runtime.sendMessage<unknown, Reply<R['kind']>>(request),
    request,
  );
  if (reply.ok) return reply.value;
  throw new Error(`${request.kind}: ${JSON.stringify(reply)}`);
}

export async function itemOf(worker: Worker, id: string): Promise<Item> {
  return worker.evaluate(
    async ({ marfa, id }) => {
      const { tokens } = await chrome.storage.local.get<{ tokens: { access_token: string } }>(
        'tokens',
      );
      const response = await fetch(`${marfa}/items/${id}?state=any`, {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      });
      return ((await response.json()) as { item: Item }).item;
    },
    { marfa: MARFA, id },
  );
}

/** Notes the ID of each item the worker posts to Marfa, and each toolbar icon it sets. */
export async function watch(worker: Worker): Promise<void> {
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

export const made = (worker: Worker) =>
  worker.evaluate(() => (globalThis as unknown as { made: string[] }).made.slice());

export async function setKind(worker: Worker, kind: string, enabled: boolean): Promise<void> {
  await worker.evaluate(
    async ({ key, enabled }) => {
      const stored = (await chrome.storage.sync.get(key))[key] as object | undefined;
      await chrome.storage.sync.set({ [key]: { ...stored, enabled } });
    },
    { key: `kind.${kind}`, enabled },
  );
}

/** Clicks a menu item in the worker, as Chrome does once the owner chooses it. */
export async function click(
  worker: Worker,
  tabId: number,
  info: Record<string, unknown>,
): Promise<void> {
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
export async function readPill(page: Page): Promise<string | null> {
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
export async function pill(page: Page): Promise<string | null> {
  const until = Date.now() + 15_000;
  let words = await readPill(page);
  while (words === 'Saving…' && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    words = await readPill(page);
  }
  return words;
}

export async function clearPill(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.querySelector(':root > div')?.remove();
  });
}

/** Opens the popup for a tab in a tab of its own, where its `window.close()` closes the tab. */
export async function popup(context: BrowserContext, tabId: number): Promise<Page> {
  const page = await context.newPage();
  page.on('pageerror', (error) => {
    console.log(`  popup error: ${error.message}`);
  });
  await page.setViewportSize({ width: 360, height: 620 });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(`chrome-extension://${EXTENSION_ID}/popup.html?tab=${String(tabId)}`);
  return page;
}
