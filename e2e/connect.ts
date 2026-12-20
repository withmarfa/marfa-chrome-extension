// Connects the built extension to a real Marfa in Chromium, and checks signing in, a restart, a refresh shared
// by several pages, asking for one more type, a lapsed sign-in, Disconnect and the problems the Connect page
// names. Run `pnpm build`, then `pnpm test:e2e` with MARFA_E2E_URL, MARFA_E2E_USERNAME and MARFA_E2E_PASSWORD
// set for a throwaway Marfa whose owner signs in with a password (e2e/README.md).
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type BrowserContext, type Page, type Worker } from 'playwright';
import type { browser } from 'wxt/browser';

// The extension's own `chrome`, in the code these tests run inside its pages and its worker.
declare const chrome: typeof browser;

const EXTENSION_ID = 'mkcmhkdbkmdahgcomfagibpelcbfande';
const BUILT = new URL('../.output/chrome-mv3', import.meta.url).pathname;
const SHOTS = process.env.MARFA_E2E_SCREENSHOTS ?? null;

function need(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} (e2e/README.md).`);
  return value;
}

const MARFA = new URL(need('MARFA_E2E_URL')).origin;
const USERNAME = need('MARFA_E2E_USERNAME');
const PASSWORD = need('MARFA_E2E_PASSWORD');

let failures = 0;
function check(name: string, ok: boolean, detail = ''): void {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail && !ok ? `: ${detail}` : ''}`);
}

interface Stored {
  connection?: { status: string; clientId: string; scope: string; username: string | null };
  tokens?: { accessToken: string; refreshToken: string | null; expiresAt: number };
}

async function listen(handler: Parameters<typeof createServer>[1]): Promise<Server> {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server;
}

const portOf = (server: Server) => (server.address() as AddressInfo).port;

// Chrome's own prompt for host access can't be answered in a test, so the copy under test is granted the
// test hosts at install, and `chrome.permissions.request` resolves at once, as it does once the owner allows.
async function extensionCopy(root: string, hosts: string[]): Promise<string> {
  const folder = join(root, 'extension');
  await cp(BUILT, folder, { recursive: true });
  const manifestPath = join(folder, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as Record<string, unknown>;
  manifest.host_permissions = hosts;
  await writeFile(manifestPath, JSON.stringify(manifest));
  return folder;
}

async function launch(profile: string, extension: string): Promise<BrowserContext> {
  return chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    headless: process.env.MARFA_E2E_HEADED !== '1',
    viewport: { width: 1280, height: 715 },
    deviceScaleFactor: 2,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
}

async function workerOf(context: BrowserContext): Promise<Worker> {
  return context.serviceWorkers()[0] ?? context.waitForEvent('serviceworker');
}

async function stored(worker: Worker): Promise<Stored> {
  return worker.evaluate(() => chrome.storage.local.get<Stored>(null));
}

async function shot(page: Page, name: string): Promise<void> {
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}

async function openPage(context: BrowserContext, path: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${EXTENSION_ID}/${path}`);
  return page;
}

/**
 * Signs the owner in on Marfa's page in the approval window, if it asks, and allows what it offers. Answers the
 * page's words, or `null` when Marfa approved without showing a page, as it does for an app it already holds.
 */
async function approve(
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

async function problemAfter(
  page: Page,
  typed: string,
  selector = '#connect-problem',
): Promise<string> {
  await page.fill('#address', typed);
  await page.click('#connect button[type=submit]');
  await page.locator(`${selector}:not(:empty)`).waitFor({ timeout: 20_000 });
  return page.locator(selector).innerText();
}

async function postForm(path: string, form: Record<string, string>): Promise<number> {
  const response = await fetch(`${MARFA}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form),
  });
  return response.status;
}

const root = await mkdtemp(join(tmpdir(), 'marfa-chrome-e2e-'));
const notMarfa = await listen((_request, response) => {
  response.writeHead(404).end('Not found');
});
const closed = await listen(() => undefined);
const closedPort = portOf(closed);
await new Promise((resolve) => closed.close(resolve));
let context: BrowserContext | undefined;

try {
  const extension = await extensionCopy(root, [`${MARFA}/*`, 'http://127.0.0.1/*']);
  const profile = join(root, 'profile');
  context = await launch(profile, extension);
  let worker = await workerOf(context);
  check(
    'the extension has its fixed ID',
    new URL(worker.url()).host === EXTENSION_ID,
    worker.url(),
  );

  const opening = context.waitForEvent('page', (page) => page.url().endsWith('/connect.html'));
  const popup = await openPage(context, 'popup.html');
  const connect = await opening;
  // Chrome lets only a real popup close itself, so the popup opened here as a page is closed by hand.
  await popup.close();
  check('the popup opens Connect in a tab when not connected', true);
  await connect.locator('#connect:not([hidden])').waitFor();

  const empty = await problemAfter(connect, '');
  check('an empty address is named', empty === 'Enter your Marfa’s address.', empty);
  const invalid = await problemAfter(connect, 'not an address');
  check('a text that is no address is named', invalid.startsWith('Enter a web address'), invalid);
  const wrong = await problemAfter(connect, `http://127.0.0.1:${String(portOf(notMarfa))}`);
  check('a server that is no Marfa is named', wrong.includes('isn’t a Marfa'), wrong);
  const unreachable = await problemAfter(connect, `http://127.0.0.1:${String(closedPort)}`);
  check('an unreachable Marfa is named', unreachable.startsWith('Can’t reach'), unreachable);

  await connect.evaluate(() => {
    chrome.permissions.request = () => Promise.resolve(false);
  });
  const refused = await problemAfter(connect, MARFA);
  check(
    'refused access is named',
    refused.startsWith('To connect, allow Marfa for Chrome'),
    refused,
  );
  await connect.reload();
  await connect.locator('#connect:not([hidden])').waitFor();

  await connect.fill('#address', new URL(MARFA).host);
  await connect.locator('#connect-problem').evaluate((line) => (line.textContent = ''));
  await connect.locator('#address').blur();
  // The label lifts over 0.125 s once the field holds text.
  await connect.waitForTimeout(300);
  await shot(connect, '02-connect');
  const windowOpened = context.waitForEvent('page', (page) => page.url().startsWith(MARFA));
  await connect.click('#connect button[type=submit]');
  await (await windowOpened).close();
  await connect.locator('#connect-problem:not(:empty)').waitFor();
  check(
    'closing the approval window is named',
    (await connect.locator('#connect-problem').innerText()) === 'Connecting was canceled.',
  );

  const offered = await approve(context, () => connect.click('#connect button[type=submit]'));
  check(
    'Marfa names the app on its approval page',
    offered?.includes('Marfa for Chrome') === true,
    offered ?? '',
  );
  await connect.locator('#connected:not([hidden])').waitFor({ timeout: 20_000 });
  const lede = await connect.locator('[data-signed-in]').innerText();
  check(
    'Connected names the owner and the address',
    lede === `Signed in as ${USERNAME} at ${new URL(MARFA).host}.`,
    lede,
  );
  await shot(connect, '03-connected');

  let state = await stored(worker);
  check('tokens are kept in local storage', typeof state.tokens?.refreshToken === 'string');
  const synced = await worker.evaluate(() => chrome.storage.sync.get(null));
  check(
    'nothing is kept in synced storage',
    Object.keys(synced).length === 0,
    JSON.stringify(synced),
  );
  check(
    'the grant holds the first scopes',
    ['core.bookmark:write', 'core.highlight:write', 'offline_access'].every((scope) =>
      state.connection?.scope.split(' ').includes(scope),
    ),
    state.connection?.scope,
  );

  await context.close();
  context = await launch(profile, extension);
  worker = await workerOf(context);
  const settings = await openPage(context, 'settings.html');
  await settings.locator('[data-signed]:not([hidden])').waitFor();
  check(
    'still signed in after Chrome restarts',
    (await settings.locator('[data-username]').innerText()) === USERNAME,
  );
  await shot(settings, '20-settings-account');

  state = await stored(worker);
  const before = state.tokens;
  await worker.evaluate(async () => {
    const { tokens } = await chrome.storage.local.get<{ tokens: object }>('tokens');
    await chrome.storage.local.set({ tokens: { ...tokens, expiresAt: 0 } });
    const counted = globalThis as unknown as { refreshes: number; fetch: typeof fetch };
    counted.refreshes = 0;
    const real = counted.fetch.bind(globalThis);
    counted.fetch = (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.endsWith('/oauth/token')) counted.refreshes++;
      return real(input, init);
    };
  });
  const pages = [
    settings,
    await openPage(context, 'connect.html'),
    await openPage(context, 'connect.html'),
  ];
  const answers = await Promise.all(
    pages.map((page) =>
      page.evaluate(() => chrome.runtime.sendMessage({ kind: 'refresh-profile' })),
    ),
  );
  const refreshes = await worker.evaluate(
    () => (globalThis as unknown as { refreshes: number }).refreshes,
  );
  state = await stored(worker);
  check(
    'three pages at once share one refresh',
    refreshes === 1,
    `refreshes: ${String(refreshes)}`,
  );
  check(
    'every caller is answered while connected',
    answers.every((answer) => JSON.stringify(answer).includes('"state":"connected"')),
    JSON.stringify(answers),
  );
  check(
    'the refresh replaced both tokens',
    state.tokens?.refreshToken !== before?.refreshToken &&
      state.tokens?.accessToken !== before?.accessToken &&
      (state.tokens?.expiresAt ?? 0) > Date.now(),
  );
  const reused = await postForm('/oauth/token', {
    grant_type: 'refresh_token',
    refresh_token: before?.refreshToken ?? '',
    client_id: state.connection?.clientId ?? '',
  });
  check('Marfa refuses the replaced refresh token', reused === 400, String(reused));
  state = await stored(worker);
  const afterReuse: unknown = await pages[1]?.evaluate(() =>
    chrome.runtime.sendMessage<object, unknown>({ kind: 'refresh-profile' }),
  );
  check(
    'reusing a spent refresh token ends the chain, and the sign-in lapses',
    JSON.stringify(afterReuse).includes('"state":"lapsed"') ||
      (await stored(worker)).connection?.status === 'lapsed',
    JSON.stringify(afterReuse),
  );

  const again = await openPage(context, 'connect.html');
  await again.locator('#again:not([hidden])').waitFor();
  await shot(again, 'sign-in-again');
  const asked = await approve(context, () => again.click('[data-action="again"]'), {
    mayPass: true,
  });
  console.log(
    `  (Sign In Again ${asked === null ? 'passed without a page' : 'showed the approval page'})`,
  );
  await again.locator('#connected:not([hidden])').waitFor({ timeout: 20_000 });
  state = await stored(worker);
  check('Sign In Again connects to the same address', state.connection?.status === 'connected');

  await approve(context, () =>
    again.evaluate(async () => {
      const began = await chrome.runtime.sendMessage<object, { value: { url: string } }>({
        kind: 'begin',
        begin: { purpose: 'more', types: ['core.task'] },
      });
      const answer = await chrome.identity
        .launchWebAuthFlow({ url: began.value.url, interactive: true })
        .catch(() => null);
      await chrome.runtime.sendMessage<object, unknown>({ kind: 'finish', answer: answer ?? null });
    }),
  );
  state = await stored(worker);
  check(
    'Allow in Marfa adds a type to the grant',
    state.connection?.scope.split(' ').includes('core.task:write') === true,
    state.connection?.scope,
  );

  const token = state.tokens?.refreshToken ?? '';
  const clientId = state.connection?.clientId ?? '';
  await settings.reload();
  await settings.click('[data-action="disconnect"]');
  await settings.locator('[data-unsigned]:not([hidden])').waitFor();
  await settings.locator('[data-note]:not(:empty)').waitFor();
  const note = await settings.locator('[data-note]').innerText();
  check('Disconnect says Marfa confirmed it', note.startsWith('Disconnected. Your Marfa'), note);
  state = await stored(worker);
  check(
    'Disconnect forgets the tokens',
    state.tokens === undefined && state.connection === undefined,
  );
  const afterDisconnect = await postForm('/oauth/token', {
    grant_type: 'refresh_token',
    refresh_token: token,
    client_id: clientId,
  });
  check(
    'Marfa refuses the tokens after Disconnect',
    afterDisconnect >= 400,
    String(afterDisconnect),
  );
  const relaunched = await openPage(context, 'connect.html');
  await relaunched.locator('#connect:not([hidden])').waitFor();
  check(
    'Connect keeps the address after Disconnect',
    (await relaunched.inputValue('#address')) === new URL(MARFA).host,
  );
  await context.close();

  const everywhere = await extensionCopy(join(root, 'all'), ['<all_urls>']);
  context = await launch(join(root, 'profile-all'), everywhere);
  await workerOf(context);
  const allSettings = await openPage(context, 'settings.html');
  await allSettings.locator('[data-all-sites-allowed]:not([hidden])').waitFor();
  check('Settings shows access to all sites when Chrome has granted it', true);
  await shot(allSettings, '20-settings-all-sites');
} finally {
  await context?.close();
  notMarfa.close();
  await rm(root, { recursive: true, force: true });
}

console.log(failures === 0 ? 'ALL PASSED' : `${String(failures)} FAILED`);
process.exitCode = failures === 0 ? 0 : 1;
