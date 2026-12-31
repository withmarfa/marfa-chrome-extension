// Connects the built extension to a real Marfa in Chromium, and checks signing in, a restart, a refresh shared
// by several pages, asking for one more type, a lapsed sign-in, Disconnect, the access left when access to all
// sites turns off, a Marfa that moved, and the problems the Connect page names. Run `pnpm build`, then
// `pnpm test:e2e` with MARFA_E2E_URL, MARFA_E2E_USERNAME and MARFA_E2E_PASSWORD set for a throwaway Marfa whose
// owner signs in with a password (e2e/README.md).
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page, Worker, BrowserContext } from 'playwright';
import type { browser } from 'wxt/browser';
import {
  ADMIN_KEY,
  admin,
  approve,
  check,
  connectedAt,
  EXTENSION_ID,
  extensionCopy,
  grantedThenOptional,
  launch,
  listen,
  MARFA,
  oldAddress,
  openPage,
  portOf,
  report,
  USERNAME,
  workerOf,
} from './browser.ts';

// The extension's own `chrome`, in the code these tests run inside its pages and its worker.
declare const chrome: typeof browser;

const SHOTS = process.env.MARFA_E2E_SCREENSHOTS ?? null;

interface Stored {
  connection?: {
    status: string;
    server: { issuer: string };
    clientId: string;
    scope: string;
    username: string | null;
  };
  tokens?: { access_token: string; refresh_token?: string; expires_at: number };
}

// A content script on 127.0.0.1 writes into the page's title what it can read and write of each storage area,
// as a content script on any page could try.
const PROBE = {
  matches: ['http://127.0.0.1/*'],
  code: `const tried = (name, attempt) => attempt().then(
    (items) => name + ' read ' + JSON.stringify(items ?? null),
    (error) => name + ' refused ' + error.message);
  Promise.all([
    tried('local', () => chrome.storage.local.get(null)),
    tried('sync', () => chrome.storage.sync.get(null)),
    tried('sync-write', () => chrome.storage.sync.set({ probe: 1 })),
    tried('session', () => chrome.storage.session.get(null)),
  ]).then((results) => { document.title = results.join(' | '); });`,
};

/** What the probe managed, area by area, on a page it runs in. */
async function probe(context: BrowserContext, port: number): Promise<string[]> {
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${String(port)}/`);
  await page.waitForFunction(() => document.title !== 'page');
  const lines = (await page.title()).split(' | ');
  await page.close();
  return lines;
}

const allRefused = (lines: string[]) =>
  lines.length === 4 && lines.every((line) => line.split(' ')[1] === 'refused');

async function activeOrigins(page: Page): Promise<string[]> {
  return page.evaluate(async () => (await chrome.permissions.getAll()).origins ?? []);
}

async function connectIn(context: BrowserContext): Promise<Page> {
  const page = await openPage(context, 'connect.html');
  await page.locator('#connect:not([hidden])').waitFor();
  await page.fill('#address', new URL(MARFA).host);
  await approve(context, () => page.click('#connect button[type=submit]'), { mayPass: true });
  await page.locator('#connected:not([hidden])').waitFor({ timeout: 20_000 });
  return page;
}

async function stored(worker: Worker): Promise<Stored> {
  return worker.evaluate(() => chrome.storage.local.get<Stored>(null));
}

async function shot(page: Page, name: string): Promise<void> {
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`) });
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

/** Makes the worker's `fetch` answer Marfa's token endpoint with `answer`, or puts the real one back. */
async function tokenEndpointAnswers(
  worker: Worker,
  answer: { status: number; body: string; type: string } | null,
): Promise<void> {
  await worker.evaluate((answer) => {
    const scope = globalThis as unknown as { fetch: typeof fetch; realFetch?: typeof fetch };
    scope.realFetch ??= scope.fetch;
    const real = scope.realFetch;
    scope.fetch = (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (!answer || !url.endsWith('/oauth/token')) return real(input, init);
      return Promise.resolve(
        new Response(answer.body, {
          status: answer.status,
          headers: { 'Content-Type': answer.type },
        }),
      );
    };
  }, answer);
}

/** How many approvals Marfa lists for a client, when an admin key was given. */
async function approvalsOf(clientId: string): Promise<number | null> {
  if (!ADMIN_KEY) return null;
  const response = await admin('/grants');
  const { data } = (await response.json()) as { data: { client_id: string }[] };
  return data.filter((grant) => grant.client_id === clientId).length;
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
// Answers discovery over http with a redirect to https, as a proxy in front of an https-only Marfa does, and
// any other address with a page for the content script to run in.
const redirecting = await listen((request, response) => {
  if (request.url?.startsWith('/.well-known/')) {
    response
      .writeHead(301, { Location: `https://${request.headers.host ?? ''}${request.url}` })
      .end();
  } else {
    response.writeHead(200, { 'Content-Type': 'text/html' }).end('<title>page</title>');
  }
});
const old = await oldAddress();
const closed = await listen(() => undefined);
const closedPort = portOf(closed);
await new Promise((resolve) => closed.close(resolve));
let context: BrowserContext | undefined;

try {
  const extension = await extensionCopy(
    join(root, 'extension'),
    [`${MARFA}/*`, 'http://127.0.0.1/*'],
    PROBE,
  );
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
  const secureHost = `127.0.0.1:${String(portOf(redirecting))}`;
  const upgraded = await problemAfter(connect, `http://${secureHost}`);
  check(
    'an http address that redirects asks for its https address',
    upgraded ===
      `Your Marfa signs in at ${secureHost}. Click Continue to let Marfa for Chrome reach it.`,
    upgraded,
  );
  await connect.fill('#address', '');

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
  check('tokens are kept in local storage', typeof state.tokens?.refresh_token === 'string');
  const probed = await probe(context, portOf(redirecting));
  check(
    'a content script can read and write no storage area',
    allRefused(probed) && !probed.join().includes(state.tokens?.refresh_token ?? '-'),
    probed.join(' | '),
  );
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
  const reopened = await probe(context, portOf(redirecting));
  check(
    'after Chrome restarts, a content script can read and write no storage area',
    allRefused(reopened),
    reopened.join(' | '),
  );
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
    await chrome.storage.local.set({ tokens: { ...tokens, expires_at: 0 } });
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
    state.tokens?.refresh_token !== before?.refresh_token &&
      state.tokens?.access_token !== before?.access_token &&
      (state.tokens?.expires_at ?? 0) > Date.now(),
  );
  for (const [name, answer] of [
    [
      'a 429 from a service in front of Marfa',
      { status: 429, body: 'Slow down', type: 'text/plain' },
    ],
    [
      'an HTML 403 from a service in front of Marfa',
      { status: 403, body: '<h1>Forbidden</h1>', type: 'text/html' },
    ],
  ] as const) {
    const kept = await stored(worker);
    await worker.evaluate(async () => {
      const { tokens } = await chrome.storage.local.get<{ tokens: object }>('tokens');
      await chrome.storage.local.set({ tokens: { ...tokens, expires_at: 0 } });
    });
    await tokenEndpointAnswers(worker, answer);
    await settings.evaluate(() => chrome.runtime.sendMessage({ kind: 'refresh-profile' }));
    await tokenEndpointAnswers(worker, null);
    const after = await stored(worker);
    check(
      `${name} keeps the sign-in and its tokens`,
      after.connection?.status === 'connected' &&
        after.tokens?.refresh_token === kept.tokens?.refresh_token,
      JSON.stringify(after.connection),
    );
  }

  const reused = await postForm('/oauth/token', {
    grant_type: 'refresh_token',
    refresh_token: before?.refresh_token ?? '',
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

  // As when the owner removes the app in Marfa: revoking the refresh token ends the approval.
  const firstClient = state.connection?.clientId ?? '';
  await postForm('/oauth/revoke', {
    token: state.tokens?.refresh_token ?? '',
    client_id: firstClient,
  });
  await settings.evaluate(() => chrome.runtime.sendMessage({ kind: 'refresh-profile' }));
  state = await stored(worker);
  check(
    'Marfa refusing the refresh with invalid_grant lapses the sign-in, keeping the client',
    state.connection?.status === 'lapsed' && state.connection.clientId === firstClient,
    JSON.stringify(state.connection),
  );
  const canceling = await openPage(context, 'connect.html');
  await canceling.locator('#again:not([hidden])').waitFor();
  const approvalOpened = context.waitForEvent('page', (opened) => opened.url().startsWith(MARFA));
  await canceling.click('[data-action="again"]');
  await (await approvalOpened).close();
  await canceling.locator('#again-problem:not(:empty)').waitFor();
  state = await stored(worker);
  check(
    'closing the Sign In Again window keeps the client',
    state.connection?.clientId === firstClient,
    JSON.stringify(state.connection),
  );
  await approve(context, () => canceling.click('[data-action="again"]'));
  await canceling.locator('#connected:not([hidden])').waitFor({ timeout: 20_000 });
  state = await stored(worker);
  check(
    'signing in again after a cancel reuses the client',
    state.connection?.status === 'connected' && state.connection.clientId === firstClient,
    JSON.stringify(state.connection),
  );
  const approvals = await approvalsOf(firstClient);
  if (approvals !== null) {
    check('Marfa lists that client’s approval once', approvals === 1, String(approvals));
  } else {
    console.log('  (Marfa’s list of apps not checked: set MARFA_E2E_ADMIN_KEY to check it)');
  }

  const token = state.tokens?.refresh_token ?? '';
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

  await approve(context, () => relaunched.click('#connect button[type=submit]'));
  await relaunched.locator('#connected:not([hidden])').waitFor({ timeout: 20_000 });
  state = await stored(worker);
  const moving = state.tokens?.refresh_token ?? '';
  const movingClient = state.connection?.clientId ?? '';
  await settings.reload();
  await settings.locator('[data-address-row]:not([hidden])').waitFor();
  await shot(settings, '21-settings-change-address');
  const connectOpened = context.waitForEvent('page', (opened) =>
    opened.url().endsWith('/connect.html'),
  );
  await settings.click('[data-action="change-address"]');
  const fresh = await connectOpened;
  await fresh.locator('#connect:not([hidden])').waitFor();
  check(
    'Change Address opens Connect with the address field empty and focused',
    (await fresh.inputValue('#address')) === '' &&
      (await fresh.evaluate(() => document.activeElement?.id)) === 'address',
  );
  state = await stored(worker);
  check(
    'Change Address forgets the tokens and the address',
    Object.keys(state).length === 0,
    JSON.stringify(Object.keys(state)),
  );
  const afterMove = await postForm('/oauth/token', {
    grant_type: 'refresh_token',
    refresh_token: moving,
    client_id: movingClient,
  });
  check('Change Address revokes at the old address', afterMove >= 400, String(afterMove));
  await context.close();

  const everywhere = await extensionCopy(join(root, 'all'), ['<all_urls>']);
  context = await launch(join(root, 'profile-all'), everywhere);
  await workerOf(context);
  const allSettings = await openPage(context, 'settings.html');
  await allSettings.locator('[data-all-sites] [role=switch][aria-checked=true]').waitFor();
  check('Settings shows access to all sites when Chrome has granted it', true);
  await shot(allSettings, '20-settings-all-sites');
  await context.close();

  const marfaPattern = `${MARFA}/*`;
  context = await grantedThenOptional(join(root, 'all-off'), [marfaPattern, '<all_urls>']);
  await connectIn(context);
  const offSettings = await openPage(context, 'settings.html');
  await offSettings.locator('[data-all-sites] [role=switch][aria-checked=true]').waitFor();
  await offSettings.locator('[data-signed]:not([hidden])').waitFor();
  // Chrome grants the Marfa's address again without a prompt, as the extension removed it itself. This copy's
  // grant came at install, so Chrome would prompt instead, and the request is answered here as Chrome would.
  await offSettings.evaluate(() => {
    const asked: unknown[] = [];
    Object.assign(window, { asked });
    chrome.permissions.request = (permissions) => {
      asked.push(permissions.origins);
      return Promise.resolve(true);
    };
  });
  await offSettings.click('[data-all-sites] [role=switch]');
  await offSettings.locator('[data-all-sites] [role=switch][aria-checked=false]').waitFor();
  const afterOff = await activeOrigins(offSettings);
  check(
    'turning off access to all sites removes the Marfa address’s access in Chrome too',
    !afterOff.includes('<all_urls>') && !afterOff.includes(marfaPattern),
    JSON.stringify(afterOff),
  );
  const askedAgain = await offSettings.evaluate(
    () => (window as unknown as { asked: unknown[] }).asked,
  );
  check(
    'so the same click asks for the Marfa address again',
    JSON.stringify(askedAgain) === JSON.stringify([[marfaPattern]]),
    JSON.stringify(askedAgain),
  );
  const offState = await stored(await workerOf(context));
  await postForm('/oauth/revoke', {
    token: offState.tokens?.refresh_token ?? '',
    client_id: offState.connection?.clientId ?? '',
  });
  await context.close();

  context = await grantedThenOptional(join(root, 'all-kept'), [marfaPattern, '<all_urls>']);
  await connectIn(context);
  const keptSettings = await openPage(context, 'settings.html');
  await keptSettings.locator('[data-signed]:not([hidden])').waitFor();
  await keptSettings.click('[data-action="disconnect"]');
  await keptSettings.locator('[data-unsigned]:not([hidden])').waitFor();
  const keptOnDisconnect = await activeOrigins(keptSettings);
  check(
    'Disconnect gives back the Marfa address’s access and keeps access to all sites',
    keptOnDisconnect.includes('<all_urls>') && !keptOnDisconnect.includes(marfaPattern),
    JSON.stringify(keptOnDisconnect),
  );
  // Connect's request would prompt for the address, which access to all sites already covers.
  const reconnecting = await openPage(context, 'connect.html');
  await reconnecting.evaluate(() => {
    chrome.permissions.request = () => Promise.resolve(true);
  });
  await reconnecting.locator('#connect:not([hidden])').waitFor();
  await approve(context, () => reconnecting.click('#connect button[type=submit]'), {
    mayPass: true,
  });
  await reconnecting.locator('#connected:not([hidden])').waitFor({ timeout: 20_000 });
  await keptSettings.reload();
  await keptSettings.locator('[data-address-row]:not([hidden])').waitFor();
  const movedOpened = context.waitForEvent('page', (opened) =>
    opened.url().endsWith('/connect.html'),
  );
  await keptSettings.click('[data-action="change-address"]');
  await movedOpened;
  await keptSettings.locator('[data-unsigned]:not([hidden])').waitFor();
  const afterMoving = await activeOrigins(keptSettings);
  check(
    'Change Address gives back the old address’s access and keeps access to all sites',
    afterMoving.includes('<all_urls>') && !afterMoving.includes(marfaPattern),
    JSON.stringify(afterMoving),
  );
  await context.close();

  // The connection made at an old address of this Marfa, whose approval has ended.
  const newHost = new URL(MARFA).host;
  const oldHost = new URL(old.origin).host;
  const oldPattern = `${old.origin}/*`;
  // Left by a move from the old host without a port, whose access covered the port too.
  const everyPort = 'http://127.0.0.1/*';
  context = await grantedThenOptional(join(root, 'moved'), [marfaPattern, oldPattern, everyPort]);
  await (await connectIn(context)).close();
  worker = await workerOf(context);
  state = await stored(worker);
  await postForm('/oauth/revoke', {
    token: state.tokens?.refresh_token ?? '',
    client_id: state.connection?.clientId ?? '',
  });
  const movedClient = state.connection?.clientId;
  /** Clicks Sign In Again, and answers what the page then says. */
  const afterClick = async (page: Page): Promise<string> => {
    await page.click('[data-action="again"]');
    await page.locator('#again-problem:not(:empty)').waitFor({ timeout: 20_000 });
    return page.locator('#again-problem').innerText();
  };
  const reopen = async (page: Page): Promise<void> => {
    await page.reload();
    await page.locator('#again:not([hidden])').waitFor();
  };

  await connectedAt(worker, `http://127.0.0.1:${String(closedPort)}`, 'lapsed');
  const signIn = await openPage(context, 'connect.html');
  await signIn.locator('#again:not([hidden])').waitFor();
  const silent = await afterClick(signIn);
  check(
    'an old address that doesn’t answer is named, with the connection as it was',
    silent.startsWith(`Can’t reach 127.0.0.1:${String(closedPort)}.`) &&
      silent.endsWith(`You’re still signed out of 127.0.0.1:${String(closedPort)}.`),
    silent,
  );

  await connectedAt(worker, old.origin, 'lapsed');
  const asItWas = JSON.stringify(await stored(worker));
  await reopen(signIn);
  const asksFor = `Your Marfa signs in at ${newHost}. Click Sign In Again to let Marfa for Chrome reach it.`;
  const named = await afterClick(signIn);
  check('Sign In Again names the address the Marfa moved to', named === asksFor, named);
  await shot(signIn, 'sign-in-again-moved');
  await signIn.evaluate(() => {
    chrome.permissions.request = () => Promise.resolve(false);
  });
  const denied = await afterClick(signIn);
  check(
    'refusing it access is named, with the connection as it was',
    denied ===
      `To connect, allow Marfa for Chrome to reach ${newHost}. You’re still signed out of ${oldHost}.` &&
      JSON.stringify(await stored(worker)) === asItWas,
    denied,
  );
  await reopen(signIn);
  await afterClick(signIn);
  const movedWindow = context.waitForEvent('page', (opened) => opened.url().startsWith(MARFA));
  await signIn.click('[data-action="again"]');
  await (await movedWindow).close();
  await signIn.locator('#again-problem:not(:empty)').waitFor();
  const closing = await signIn.locator('#again-problem').innerText();
  const accessAfterClosing = await activeOrigins(signIn);
  check(
    'so is closing the window there',
    closing === `Connecting was canceled. You’re still signed out of ${oldHost}.` &&
      JSON.stringify(await stored(worker)) === asItWas &&
      accessAfterClosing.includes(oldPattern),
    `${closing} ${JSON.stringify(accessAfterClosing)}`,
  );
  await afterClick(signIn);
  await approve(context, () => signIn.click('[data-action="again"]'));
  await signIn.locator('#connected:not([hidden])').waitFor({ timeout: 20_000 });
  state = await stored(worker);
  check(
    'allowed, it signs in there with the same client',
    state.connection?.server.issuer === MARFA && state.connection.clientId === movedClient,
    JSON.stringify(state.connection),
  );
  const afterSignIn = await activeOrigins(signIn);
  check(
    'and gives back the access to every port of the old address’s host',
    JSON.stringify(afterSignIn) === JSON.stringify([marfaPattern]),
    JSON.stringify(afterSignIn),
  );
  check(
    'the old address is only ever asked where the Marfa signs in',
    old.asked.length > 0 &&
      old.asked.every((asked) => asked === 'GET /.well-known/oauth-authorization-server'),
    old.asked.join(', '),
  );
  await postForm('/oauth/revoke', {
    token: state.tokens?.refresh_token ?? '',
    client_id: state.connection?.clientId ?? '',
  });
} finally {
  await context?.close();
  notMarfa.close();
  old.server.close();
  redirecting.close();
  await rm(root, { recursive: true, force: true });
}

report();
