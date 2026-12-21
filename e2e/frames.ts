// Draws every frame of the design that the extension shows, on real web pages, light and dark, into
// `MARFA_E2E_SCREENSHOTS`, for a person to put beside the design: Connect and Connected, the popup on a long
// article, a page with no picture, a page with no article and pages it can't read, the bar, Saved and the card,
// the pill from the menu on a page that navigates in place, and Settings. It checks only what a frame needs to be
// drawn. It loads public pages from the web, so it needs the internet as well as a Marfa. Run `pnpm build`, then
// `pnpm test:e2e:frames` with the same settings as `pnpm test:e2e` and `MARFA_E2E_SCREENSHOTS` (e2e/README.md).
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BrowserContext, Page, Worker } from 'playwright';
import type { browser } from 'wxt/browser';
import {
  ADMIN_KEY,
  check,
  click,
  extensionCopy,
  grantedThenOptional,
  launch,
  made,
  MARFA,
  openPage,
  pill,
  popup,
  purge,
  registerReading,
  report,
  value,
  watch,
  workerOf,
} from './browser.ts';
import {
  BAR,
  CARD,
  RANGE,
  clickWords,
  connect,
  drag,
  inBar,
  NOTE,
  paints,
  partOf,
  pause,
  press,
  SAVED,
  savedId,
  select,
  until,
  waitPart,
} from './page-parts.ts';

declare const chrome: typeof browser;

const SHOTS = process.env.MARFA_E2E_SCREENSHOTS;
if (!SHOTS)
  throw new Error('Set MARFA_E2E_SCREENSHOTS to the folder for the frames (e2e/README.md).');

const ARTICLE = 'https://en.wikipedia.org/wiki/Sleeping_car';
const NO_PICTURE = 'http://info.cern.ch/hypertext/WWW/TheProject.html';
const NO_ARTICLE = 'https://example.com/';
const APP = 'https://react.dev/learn';
const BLOCKED = {
  chrome: 'chrome://extensions/',
  store: 'https://chromewebstore.google.com/',
  pdf: 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf',
};

if (!ADMIN_KEY)
  throw new Error('Set MARFA_E2E_ADMIN_KEY: the frames register a type and purge what they made.');

const root = await mkdtemp(join(tmpdir(), 'marfa-chrome-e2e-frames-'));
let context: BrowserContext | undefined;
let posted: string[] = [];

type Scheme = 'light' | 'dark';
const SCHEMES: Scheme[] = ['light', 'dark'];

async function shootPage(page: Page, name: string, schemes = SCHEMES): Promise<void> {
  for (const scheme of schemes) {
    await page.emulateMedia({ colorScheme: scheme });
    await pause(150);
    await page.screenshot({ path: join(SHOTS ?? '', `${name}-${scheme}.png`) });
  }
  await page.emulateMedia({ colorScheme: 'light' });
}

async function shootPopup(page: Page, name: string): Promise<void> {
  for (const scheme of SCHEMES) {
    await page.emulateMedia({ colorScheme: scheme });
    await pause(100);
    await page
      .locator('[data-popup]')
      .screenshot({ path: join(SHOTS ?? '', `${name}-${scheme}.png`) });
  }
  await page.emulateMedia({ colorScheme: 'light' });
}

/** Opens `address` in a new tab, and answers the tab's ID, found as the one tab that is new. */
async function tabAt(context: BrowserContext, worker: Worker, address: string) {
  const ids = () => worker.evaluate(async () => (await chrome.tabs.query({})).map((tab) => tab.id));
  const before = await ids();
  const page = await context.newPage();
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(address, { waitUntil: 'load' }).catch(() => null);
  const reject = page.getByRole('button', { name: 'Reject all' }).first();
  if (page.url().startsWith('https://consent.google.com/') && (await reject.count()) > 0) {
    await reject.click();
    await page.waitForURL(address, { timeout: 15_000 }).catch(() => null);
  }
  await pause(500);
  const tabId = (await ids()).find((id) => !before.includes(id)) ?? -1;
  return { page, tabId, address: page.url() };
}

/** The first sentence of each paragraph of the article long enough to highlight, as the page's text holds it. */
async function sentences(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('#mw-content-text p'))
      .map((each) => each.textContent)
      .filter((text) => text.length > 200)
      .map((text) => /^.{60,240}?[a-z]\.(?=\s)/s.exec(text)?.[0] ?? '')
      .filter((sentence) => sentence !== '' && !sentence.includes('\n')),
  );
}

async function scrollTo(page: Page, words: string): Promise<void> {
  await page.evaluate(
    `(${RANGE})(${JSON.stringify(words)}, 0).startContainer.parentElement.scrollIntoView({ block: 'center' })`,
  );
  await pause(300);
}

async function popupFor(context: BrowserContext, tabId: number, height = 620): Promise<Page> {
  const page = await popup(context, tabId);
  await page.setViewportSize({ width: 360, height });
  await page
    .locator(
      '[data-action="save"]:not([hidden]), [data-status]:not([hidden]), [data-blocked]:not([hidden]), [data-problem]:not([hidden])',
    )
    .first()
    .waitFor({ timeout: 20_000 })
    .catch(() => null);
  await pause(400);
  return page;
}

try {
  await mkdir(SHOTS, { recursive: true });

  // Connect and Connected, without access to all sites, so Connected offers it.
  {
    const extension = await extensionCopy(join(root, 'address-only'), [`${MARFA}/*`]);
    const first = await launch(join(root, 'address-only-profile'), extension);
    context = first;
    await workerOf(first);
    const page = await openPage(first, 'connect.html');
    await page.locator('#connect:not([hidden])').waitFor();
    await shootPage(page, '02-connect-empty');
    await page.fill('#address', new URL(MARFA).host);
    await shootPage(page, '02-connect');
    await page.close();
    await connect(first);
    const connected = await openPage(first, 'connect.html');
    await connected.locator('#connected:not([hidden]), #connect:not([hidden])').first().waitFor();
    await shootPage(connected, '03-connected');
    const settings = await openPage(first, 'settings.html');
    await settings.locator('[data-signed]:not([hidden])').waitFor();
    await pause(500);
    await shootPage(settings, '20-settings-no-all-sites');
    await settings.click('[data-action="disconnect"]');
    await settings.locator('[data-note]:not(:empty)').waitFor();
    await first.close();
  }

  context = await grantedThenOptional(join(root, 'all'), [`${MARFA}/*`, '<all_urls>']);
  const worker = await workerOf(context);
  check('Reading is registered', await registerReading());
  await connect(context);
  await watch(worker);
  await worker.evaluate(async () => {
    const link = (await chrome.storage.sync.get('kind.link'))['kind.link'] as object | undefined;
    await chrome.storage.sync.set({
      'kind.link': {
        ...link,
        enabled: true,
        type: 'user.reading',
        tier: 'feed',
        collection: null,
        tags: ['web'],
        fields: { shelf: { fixed: 'To read' } },
      },
    });
  });
  const opener = await openPage(context, 'settings.html');

  // The popup on a long article: Ready, tags, the collection picker, Saved.
  const article = await tabAt(context, worker, ARTICLE);
  check('the long article opens in a tab', article.tabId !== -1, article.address);
  let page = await popupFor(context, article.tabId);
  await shootPopup(page, '05-popup-ready');
  const owned = await value(opener, { kind: 'tags' });
  const tag = owned[0]?.tag;
  if (tag !== undefined) {
    await page.click('[data-tag-input]');
    await page.keyboard.type(tag.slice(0, 2));
    await page
      .locator('[data-suggestions]:not([hidden])')
      .waitFor({ timeout: 5_000 })
      .catch(() => null);
    await shootPopup(page, '06-popup-tags');
    await page.keyboard.press('Escape');
    await page.fill('[data-tag-input]', '');
  }
  await page.click('[data-action="collection"]');
  await page.locator('[data-picker]:not([hidden])').waitFor();
  await pause(800);
  await shootPopup(page, '07-popup-collection');
  await page.keyboard.press('Escape');
  await page.fill('[data-note]', 'Compare with flying for the Berlin trip in March.');
  await page.click('[data-article]');
  await page.click('[data-action="save"]');
  await page.locator('[data-saved-now]:not([hidden])').waitFor({ timeout: 20_000 });
  // The popup closes a second after Save, so this is the one frame drawn in light alone.
  await page
    .locator('[data-popup]')
    .screenshot({ path: join(SHOTS, '08-popup-saved-now-light.png') });
  await page.close();
  const articleId = await savedId(opener, article.tabId, article.address);
  check('the article is saved', articleId !== null);

  // The bar, Saved and the card, on the saved article.
  await article.page.reload({ waitUntil: 'load' });
  await pause(1_500);
  const found = await sentences(article.page);
  check('the article has sentences to highlight', found.length >= 5, String(found.length));
  const [rested, borders, bed, fourth, fifth] = found;
  const colors = ['Yellow', 'Blue', 'Green', 'Orange', 'Purple'];
  for (const [at, words] of [rested, borders, bed, fourth, fifth].entries()) {
    if (words === undefined) continue;
    await scrollTo(article.page, words);
    await drag(article.page, words);
    const bar = await waitPart(article.page, BAR);
    if (at === 0) {
      check('the bar shows for a selection on the saved article', bar !== null);
      await shootPage(article.page, '14-highlight-bar');
    }
    await press(article.page, inBar(colors[at] ?? 'Yellow'));
    const saved = await waitPart(article.page, SAVED);
    if (at === 0) {
      check('a color shows Saved', saved !== null);
      await shootPage(article.page, '16-highlight-saved');
    }
    await pause(1_200);
  }
  if (rested !== undefined) {
    await scrollTo(article.page, rested);
    await article.page.mouse.click(5, 5);
    await clickWords(article.page, rested);
    const card = await waitPart(article.page, CARD);
    check('clicking a highlight opens its card', card !== null);
    await press(article.page, NOTE);
    await article.page.keyboard.type('The case for the Berlin trip.');
    await pause(1_500);
    await shootPage(article.page, '17-highlight-open');
    await article.page.keyboard.press('Escape');
    await pause(800);
  }
  // In dark: the bar, Saved and the card, with the system dark.
  if (borders !== undefined && fifth !== undefined) {
    await article.page.emulateMedia({ colorScheme: 'dark' });
    await scrollTo(article.page, fifth);
    await article.page.mouse.click(5, 5);
    await clickWords(article.page, fifth);
    await waitPart(article.page, CARD);
    await pause(300);
    await article.page.screenshot({ path: join(SHOTS, '19-on-page-dark-card.png') });
    await article.page.keyboard.press('Escape');
    await article.page.emulateMedia({ colorScheme: 'light' });
  }

  page = await popupFor(context, article.tabId);
  await page.locator('[data-highlights]:not([hidden])').waitFor({ timeout: 10_000 });
  await shootPopup(page, '09-popup-already-saved');

  // Your Marfa can't be reached.
  await page.close();
  await context.setOffline(true);
  page = await popupFor(context, article.tabId);
  await shootPopup(page, '11-popup-offline-open');
  await page.close();
  await context.setOffline(false);

  page = await popupFor(context, article.tabId);
  await page.fill('[data-note]', 'Compare with flying for the Berlin trip in March, and the bus.');
  await context.setOffline(true);
  await page.click('[data-title]');
  await page
    .locator('[data-problem]:not([hidden])')
    .waitFor({ timeout: 20_000 })
    .catch(() => null);
  await shootPopup(page, '11-popup-offline');
  await context.setOffline(false);
  await page.close();

  // A saved image from the menu: the pill above it.
  const image = await article.page.evaluate(() => {
    const found = Array.from(document.querySelectorAll('#mw-content-text img')).find(
      (each) => (each as HTMLImageElement).width > 150,
    ) as HTMLImageElement | undefined;
    if (found === undefined) return null;
    found.scrollIntoView({ block: 'center' });
    return found.currentSrc;
  });
  if (image !== null) {
    await pause(500);
    await click(worker, article.tabId, {
      menuItemId: 'save-image',
      mediaType: 'image',
      srcUrl: image,
    });
    check('Save Image from the menu says Saved', (await pill(article.page)) === 'Saved');
    await shootPage(article.page, '18-menu-image', ['light']);
  }

  // Move to Bin, then Undo.
  page = await popupFor(context, article.tabId);
  await page.click('[data-action="bin"]');
  await page.locator('[data-binned]:not([hidden])').waitFor({ timeout: 20_000 });
  await shootPopup(page, '10-popup-binned');
  await page.click('[data-action="undo-bin"]');
  await page.locator('[data-status]:not([hidden])').waitFor({ timeout: 20_000 });
  await page.close();

  // A page with no picture, and one with no article.
  for (const [name, address] of [
    ['05-popup-ready-no-picture', NO_PICTURE],
    ['05-popup-ready-no-article', NO_ARTICLE],
  ] as const) {
    const tab = await tabAt(context, worker, address);
    page = await popupFor(context, tab.tabId);
    await shootPopup(page, name);
    await page.close();
    await tab.page.close();
  }

  // Pages no extension can read.
  for (const [name, address] of Object.entries(BLOCKED)) {
    const tab = await tabAt(context, worker, address);
    page = await popupFor(context, tab.tabId, 300);
    check(
      `the popup can't save ${name}`,
      await page.locator('[data-blocked]').isVisible(),
      tab.address,
    );
    await shootPopup(page, `12-popup-blocked-${name}`);
    await page.close();
    await tab.page.close();
  }

  // An app that navigates in place: Highlight from the menu on a page not saved yet, then the pill.
  const app = await tabAt(context, worker, APP);
  const appWords = await app.page.evaluate(() => {
    const text = document.querySelector('article p, main p')?.textContent ?? '';
    return /^.{30,160}?\.(?=\s|$)/s.exec(text)?.[0] ?? text.slice(0, 80);
  });
  await scrollTo(app.page, appWords);
  await select(app.page, appWords);
  await click(worker, app.tabId, { menuItemId: 'highlight', selectionText: appWords });
  check(
    'Highlight from the menu saves the app page and says Saved',
    (await pill(app.page)) === 'Saved',
  );
  await shootPage(app.page, '15-16-menu-highlight-pill', ['light']);
  const appPainted = await until(
    () => paints(app.page),
    (all) => Object.values(all).some((texts) => texts.includes(appWords)),
  );
  check(
    'the app page paints its highlight',
    Object.values(appPainted).some((texts) => texts.includes(appWords)),
  );
  const next = app.page.locator('a[href^="/learn/"]').nth(2);
  await next.click();
  await pause(2_500);
  await app.page.goBack();
  const back = await until(
    () => paints(app.page),
    (all) => Object.values(all).some((texts) => texts.includes(appWords)),
    15_000,
  );
  check(
    'after navigating in place and back, the app page paints its highlight again',
    Object.values(back).some((texts) => texts.includes(appWords)),
  );
  await shootPage(app.page, 'app-repainted', ['light']);

  // Settings and each kind's page.
  await opener.reload();
  await opener.locator('[data-signed]:not([hidden])').waitFor();
  await pause(800);
  await opener.setViewportSize({ width: 1280, height: 1040 });
  await shootPage(opener, '20-settings');
  for (const [name, hash] of [
    ['21-settings-page', '#page'],
    ['22-settings-highlight', '#highlight'],
    ['23-settings-link', '#link'],
  ] as const) {
    await opener.evaluate((hash) => {
      location.hash = hash;
    }, hash);
    await pause(800);
    await opener.setViewportSize({ width: 1280, height: 940 });
    await shootPage(opener, name);
  }
  await opener.evaluate(() => {
    location.hash = '';
  });
  check('the bar stays away from a page not saved', (await partOf(app.page, BAR)) === null);
} finally {
  if (context !== undefined) {
    try {
      posted = await made(await workerOf(context));
      const page = await openPage(context, 'settings.html');
      await page.locator('[data-signed]:not([hidden])').waitFor();
      await page.click('[data-action="disconnect"]');
      await page.locator('[data-note]:not(:empty)').waitFor();
    } catch (error) {
      console.log(`  cleaning up: ${String(error)}`);
    }
    await context.close();
  }
  await purge(posted);
  await rm(root, { recursive: true, force: true });
  report();
}
