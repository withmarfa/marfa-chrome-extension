// The owner's flows from end to end, through the built extension, into a real Marfa, from Chromium: Page saved
// as an owner type after Allow in Marfa, at the address the Marfa moved to, approved on Marfa's own page; a
// highlight from the bar; Marfa's address blocked while connected, with the popup, the menu, the bar and the
// card each saying so and recovering; and Chrome started again, still signed in, with the highlight painted and
// the toolbar tick back. Chrome reaches Marfa through a proxy here that can refuse Marfa's address. Run
// `pnpm build`, then `pnpm test:e2e:flows` with the same settings as `pnpm test:e2e` and `MARFA_E2E_ADMIN_KEY`
// (e2e/README.md).
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { connect as dial, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BrowserContext, Page, Worker } from 'playwright';
import type { browser } from 'wxt/browser';
import {
  ADMIN_KEY,
  approve,
  check,
  clearPill,
  click,
  connectedAt,
  grantedThenOptional,
  itemOf,
  launch,
  listen,
  made,
  MARFA,
  oldAddress,
  openPage,
  pill,
  popup,
  portOf,
  purge,
  registerReading,
  report,
  watch,
  workerOf,
} from './browser.ts';
import {
  BAR,
  CARD,
  classed,
  clickWords,
  connect,
  drag,
  gone,
  highlightsOf,
  inBar,
  NOTE,
  painted,
  paints,
  partOf,
  pause,
  press,
  SAVED,
  savedId,
  SAY,
  until,
  waitPart,
} from './page-parts.ts';

declare const chrome: typeof browser;

if (ADMIN_KEY === null) {
  throw new Error('Set MARFA_E2E_ADMIN_KEY: the flows register a type and purge what they made.');
}

const RESTED =
  'They are people who want to arrive rested, in the middle of a city, without losing a working day to an airport.';
const BORDERS = 'Each country runs its own tracks, its own drivers and its own rules.';
const PAGES: Record<string, string> = {
  '/article': `<title>The night train comes back</title></head><body><article>
<h1>The night train comes back</h1><p>The people who ride them are not who the operators expected. ${RESTED}</p>
<p>The hard part is not the trains. ${BORDERS} A sleeper that crosses three borders has to satisfy all of them.</p>
</article>`,
  '/other': `<title>Another page</title></head><body><p>Nobody has saved this page yet.</p>`,
};

const site = await listen((request, response) => {
  const body = PAGES[new URL(request.url ?? '/', 'http://x').pathname];
  if (body === undefined) {
    response.writeHead(404).end();
    return;
  }
  response
    .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    .end(`<!doctype html><html lang="en"><head>${body}</body></html>`);
});
const SITE = `http://127.0.0.1:${String(portOf(site))}`;

// Chrome sends every https request through this proxy, and loopback pages around it. While `blocked`, it
// refuses tunnels to Marfa's host and ends those open, as a network that drops Marfa's address would.
const MARFA_HOST = new URL(MARFA).hostname;
const marfaTunnels = new Set<Socket>();
let blocked = false;
const proxy = createServer((_, response) => response.writeHead(405).end());
proxy.on('connect', (request, client: Socket, head: Buffer) => {
  const [host = '', port = '443'] = (request.url ?? '').split(':');
  if (blocked && host === MARFA_HOST) {
    client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n');
    return;
  }
  const upstream = dial(Number(port), host, () => {
    client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    upstream.write(head);
    upstream.pipe(client);
    client.pipe(upstream);
  });
  upstream.on('error', () => client.destroy());
  client.on('error', () => upstream.destroy());
  client.on('close', () => upstream.destroy());
  if (host === MARFA_HOST) {
    marfaTunnels.add(client);
    client.on('close', () => marfaTunnels.delete(client));
  }
});
await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve));
const PROXY = [`--proxy-server=http://127.0.0.1:${String(portOf(proxy))}`];

function block(on: boolean): void {
  blocked = on;
  if (on) for (const tunnel of marfaTunnels) tunnel.destroy();
}

const old = await oldAddress();
const root = await mkdtemp(join(tmpdir(), 'marfa-chrome-e2e-flows-'));
let context: BrowserContext | undefined;
const posted = new Set<string>();

async function tabOf(context: BrowserContext, worker: Worker, path: string) {
  const page = await context.newPage();
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(`${SITE}${path}`);
  const tabId = await worker.evaluate(async (address) => {
    const tabs = await chrome.tabs.query({ url: address });
    return Math.max(-1, ...tabs.map((each) => each.id ?? -1));
  }, `${SITE}${path}`);
  return { page, tabId, address: `${SITE}${path}` };
}

async function remember(worker: Worker): Promise<void> {
  for (const id of await made(worker)) posted.add(id);
}

const icons = (worker: Worker) =>
  worker.evaluate(
    () => (globalThis as unknown as { icons: { tabId?: number; path?: unknown }[] }).icons,
  );
const ticked = (all: { tabId?: number; path?: unknown }[], tabId: number) =>
  all.some((each) => each.tabId === tabId && JSON.stringify(each.path).includes('/icon/saved/'));

/** The popup's foot once it says something went wrong. */
async function problemIn(page: Page): Promise<string | null> {
  const shown = await page
    .locator('[data-problem]:not([hidden])')
    .waitFor({ timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
  return shown ? page.locator('[data-problem-words]').innerText() : null;
}

try {
  check('Reading is registered', await registerReading());
  context = await grantedThenOptional(join(root, 'browser'), [`${MARFA}/*`, '<all_urls>'], PROXY);
  let worker = await workerOf(context);
  await connect(context);
  await watch(worker);
  const opener = await openPage(context, 'settings.html');

  // Page saved as an owner type, after Allow in Marfa.
  const settings = await openPage(context, 'settings.html#page');
  await settings.locator('[data-kind-page]:not([hidden])').waitFor();
  await settings.selectOption('[data-kind-page] select[aria-label="Type"]', 'user.reading');
  const allow = settings.locator('[data-kind-page] button.allow');
  await allow.waitFor({ timeout: 10_000 });
  check(
    'choosing a type the app can’t write yet says so, with Allow in Marfa',
    (await settings.locator('[data-kind-page]').innerText()).includes('Can’t save Reading yet'),
  );
  await connectedAt(worker, old.origin, 'connected');
  await allow.click();
  const kindNote = settings.locator('[data-kind-note]:not(:empty)');
  await kindNote.waitFor({ timeout: 20_000 });
  const movedNote = await kindNote.innerText();
  check(
    'when the Marfa moved, Allow in Marfa names its new address first',
    movedNote ===
      `Your Marfa signs in at ${new URL(MARFA).host}. Click Allow in Marfa to let Marfa for Chrome reach it.`,
    movedNote,
  );
  await allow.waitFor();
  const offered = await approve(context, () => allow.click());
  check(
    'Allow in Marfa opens Marfa’s own page, which asks for Reading',
    offered?.includes('Reading') === true,
    offered ?? 'no page',
  );
  check(
    'once approved, the warning goes',
    await allow
      .waitFor({ state: 'detached', timeout: 15_000 })
      .then(() => true)
      .catch(() => false),
  );
  await settings.close();

  const article = await tabOf(context, worker, '/article');
  let page = await popup(context, article.tabId);
  await page.locator('[data-action="save"]').waitFor();
  await page.click('[data-action="save"]');
  await page.waitForEvent('close', { timeout: 15_000 });
  const pageId = await savedId(opener, article.tabId, article.address);
  const saved = pageId === null ? null : await itemOf(worker, pageId);
  check(
    'the popup saves the page as Reading',
    saved?.type === 'user.reading' && saved.properties.url === article.address,
    JSON.stringify(saved?.type),
  );

  // A highlight from the bar.
  await article.page.reload();
  await pause(1_500);
  await drag(article.page, RESTED);
  check('the bar shows on the saved page', (await waitPart(article.page, BAR)) !== null);
  await press(article.page, inBar('Blue'));
  check('a color shows Saved', (await waitPart(article.page, SAVED)) !== null);
  check(
    'and paints the highlight',
    painted(
      await until(
        () => paints(article.page),
        (all) => painted(all, 'blue', RESTED),
      ),
      'blue',
      RESTED,
    ),
  );

  // Marfa's address blocked while connected.
  block(true);
  page = await popup(context, article.tabId);
  const opened = await problemIn(page);
  check(
    'blocked, the popup says it can’t connect, with Try Again',
    opened === 'Can’t connect to your Marfa' &&
      (await page.locator('[data-action="problem"]').innerText()) === 'Try Again',
    opened ?? 'no problem shown',
  );

  const other = await tabOf(context, worker, '/other');
  await click(worker, other.tabId, { menuItemId: 'save-page' });
  const refused = await pill(other.page);
  check(
    'blocked, the menu’s Save Page says it can’t connect',
    refused?.includes('Can’t connect to your Marfa') === true,
    refused ?? 'no pill',
  );

  await article.page.bringToFront();
  await drag(article.page, BORDERS);
  await waitPart(article.page, BAR);
  await press(article.page, inBar('Green'));
  const barSaid = await until(
    () =>
      partOf(
        article.page,
        (part) => classed('bar')(part) && part.attrs['data-state'] === 'problem',
      ),
    (part) => part !== null,
  );
  check(
    'blocked, the bar says it can’t connect, and paints nothing',
    barSaid?.text === 'Can’t connect to your Marfa.' &&
      !painted(await paints(article.page), 'green', BORDERS),
    barSaid?.text,
  );

  await article.page.keyboard.press('Escape');
  await article.page.mouse.click(5, 5);
  await clickWords(article.page, RESTED);
  await waitPart(article.page, CARD);
  await press(article.page, NOTE);
  await article.page.keyboard.type('Written while Marfa was away.');
  const cardSaid = await until(
    () => partOf(article.page, SAY),
    (part) => part?.text.startsWith('Can’t connect to your Marfa.') === true,
  );
  check(
    'blocked, the card says it can’t connect, with Try Again',
    cardSaid?.text === 'Can’t connect to your Marfa.Try Again',
    cardSaid?.text,
  );

  // Marfa back.
  block(false);
  await press(article.page, (part) => part.tag === 'button' && part.text === 'Try Again');
  check('back, Try Again in the card saves the note', await gone(article.page, SAY, 15_000));
  await article.page.keyboard.press('Escape');

  await page.click('[data-action="problem"]');
  check(
    'back, Try Again in the popup finds the saved page',
    await page
      .locator('[data-highlights]:not([hidden])')
      .waitFor({ timeout: 15_000 })
      .then(() => true)
      .catch(() => false),
  );
  await page.close();

  await other.page.bringToFront();
  await clearPill(other.page);
  await click(worker, other.tabId, { menuItemId: 'save-page' });
  const savedPill = await pill(other.page);
  check('back, the menu’s Save Page saves', savedPill === 'Saved', savedPill ?? 'no pill');

  await article.page.reload();
  await pause(1_500);
  await drag(article.page, BORDERS);
  await waitPart(article.page, BAR);
  await press(article.page, inBar('Green'));
  check('back, the bar saves', (await waitPart(article.page, SAVED)) !== null);
  await remember(worker);

  const highlights = await highlightsOf(opener, pageId);
  check(
    'and Marfa holds the note written while it was away',
    highlights.some((each) => each.note === 'Written while Marfa was away.'),
    JSON.stringify(highlights),
  );

  // Chrome started again.
  await context.close();
  context = await launch(
    join(root, 'browser', 'profile'),
    join(root, 'browser', 'extension'),
    PROXY,
  );
  worker = await workerOf(context);
  await watch(worker);
  const again = await openPage(context, 'settings.html');
  check(
    'after Chrome starts again, still signed in',
    await again
      .locator('[data-signed]:not([hidden])')
      .waitFor({ timeout: 10_000 })
      .then(() => true)
      .catch(() => false),
  );
  const back = await tabOf(context, worker, '/article');
  const after = await until(
    () => paints(back.page),
    (all) => painted(all, 'blue', RESTED) && painted(all, 'green', BORDERS),
  );
  check(
    'the highlights are painted again',
    painted(after, 'blue', RESTED) && painted(after, 'green', BORDERS),
    JSON.stringify(after),
  );
  const tick = await until(
    () => icons(worker),
    (all) => ticked(all, back.tabId),
  );
  check('the toolbar tick is back', ticked(tick, back.tabId), JSON.stringify(tick));
} finally {
  block(false);
  if (context !== undefined) {
    try {
      const worker = await workerOf(context);
      await remember(worker);
      const page = await openPage(context, 'settings.html');
      await page.locator('[data-signed]:not([hidden])').waitFor();
      await page.click('[data-action="disconnect"]');
      await page.locator('[data-note]:not(:empty)').waitFor();
      const note = await page.locator('[data-note]').innerText();
      check(
        'Disconnect revokes the app at Marfa',
        note.startsWith('Disconnected. Your Marfa'),
        note,
      );
    } catch (error) {
      console.log(`  cleaning up: ${String(error)}`);
    }
    await context.close();
  }
  await purge([...posted]);
  site.close();
  old.server.close();
  proxy.close();
  await rm(root, { recursive: true, force: true });
  report();
}
