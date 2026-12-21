// Drives the built extension's popup against a real Marfa, from Chromium: opening it before connecting, a page it
// can't save, the Ready form with its tags and collections, the draft kept per tab, Save and closing, the saved page
// with its live edits, Article text and Undo, Move to Bin and Undo, a page in the Bin, a lapsed sign-in, an
// unreachable Marfa and the toolbar shortcut. Run `pnpm build`, then `pnpm test:e2e:popup` with the same settings
// as `pnpm test:e2e` (e2e/README.md).
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BrowserContext, Page, Worker } from 'playwright';
import type { browser } from 'wxt/browser';
import type { Answers } from '../lib/messages.ts';
import {
  ADMIN_KEY,
  admin,
  approve,
  check,
  extensionCopy,
  launch,
  listen,
  MARFA,
  openPage,
  popup,
  portOf,
  purge,
  report,
  value,
  workerOf,
} from './browser.ts';

declare const chrome: typeof browser;

const SHOTS = process.env.MARFA_E2E_SCREENSHOTS ?? null;

// A 16×10 PNG in blue.
const COVER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAABAAAAAKCAIAAAAy3EnLAAAAFElEQVR4nGOIXvKUJMQwqmFoagAAPRkukAab14AAAAAASUVORK5CYII=',
  'base64',
);
const PARAGRAPHS = Array.from(
  { length: 12 },
  (_, at) =>
    `<p>Paragraph ${String(at + 1)} of the story. The river ran high that spring, and the town met at the bridge ` +
    'each evening to watch the water and talk about what the summer would bring to the valley and its farms.</p>',
).join('\n');
const LONG_TITLE =
  'A very long title for a page that keeps going well past the width of the popup, so that it has to wrap ' +
  'onto a second line and then stop';

const root = await mkdtemp(join(tmpdir(), 'marfa-chrome-e2e-popup-'));
const site = await listen((request, response) => {
  const path = new URL(request.url ?? '/', 'http://x').pathname;
  const html = (body: string) =>
    response.writeHead(200, { 'Content-Type': 'text/html' }).end(`<!doctype html>${body}`);
  if (path === '/cover.png') {
    response.writeHead(200, { 'Content-Type': 'image/png' }).end(COVER);
  } else if (path === '/story') {
    html(`<html lang="en"><head><title>The river in spring</title>
<meta property="og:title" content="The river in spring">
<meta property="og:image" content="/cover.png">
</head><body><article><h1>The river in spring</h1>${PARAGRAPHS}</article></body></html>`);
  } else if (path === '/paper.pdf') {
    html('<p>A paper.</p>');
  } else {
    html(`<html lang="en"><head><title>${LONG_TITLE}</title></head><body></body></html>`);
  }
});
const SITE = `http://127.0.0.1:${String(portOf(site))}`;
let context: BrowserContext | undefined;

async function tabOf(opener: Page, path: string): Promise<number> {
  return opener.evaluate(async (path) => {
    const tabs = await chrome.tabs.query({});
    return tabs.find((each) => each.url?.endsWith(path))?.id ?? -1;
  }, path);
}

/** The page that opened at `path` since `before`, as its address is still blank when Playwright first sees it. */
async function opensAt(
  context: BrowserContext,
  before: Page[],
  path: string,
): Promise<Page | null> {
  for (let waited = 0; waited < 10_000; waited += 100) {
    const found = context
      .pages()
      .find((each) => !before.includes(each) && each.url().includes(path));
    if (found !== undefined) return found;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return null;
}

const ready = (page: Page) =>
  page.locator('[data-action="save"]:not([hidden]):not([disabled])').waitFor();
const saved = (page: Page) => page.locator('[data-status]:not([hidden])').waitFor();
const statusOf = (page: Page) => page.locator('[data-status]').innerText();

async function closes(page: Page, timeout = 4_000): Promise<boolean> {
  if (page.isClosed()) return true;
  return page
    .waitForEvent('close', { timeout })
    .then(() => true)
    .catch(() => false);
}

/** Saves the popup as the design's frame `name`, light and dark. */
async function shoot(page: Page, name: string): Promise<void> {
  if (SHOTS === null) return;
  const box = page.locator('[data-popup]');
  await box.screenshot({ path: join(SHOTS, `${name}-light.png`) });
  await page.emulateMedia({ colorScheme: 'dark' });
  await box.screenshot({ path: join(SHOTS, `${name}-dark.png`) });
  await page.emulateMedia({ colorScheme: 'light' });
}

async function draftOf(worker: Worker, tabId: number): Promise<Record<string, unknown> | null> {
  return worker.evaluate(
    async (key) => {
      const stored = await chrome.storage.session.get(key);
      const kept = stored[key] as { draft: Record<string, unknown> } | undefined;
      return kept?.draft ?? null;
    },
    `draft.${String(tabId)}`,
  );
}

async function lookup(opener: Page, tabId: number, path: string): Promise<Answers['lookup']> {
  return value(opener, {
    kind: 'lookup',
    tabId,
    page: { address: `${SITE}${path}`, canonical: null },
  });
}

async function setStatus(worker: Worker, status: 'connected' | 'lapsed'): Promise<void> {
  await worker.evaluate(async (status) => {
    const { connection } = await chrome.storage.local.get<{ connection: object }>('connection');
    await chrome.storage.local.set({ connection: { ...connection, status } });
  }, status);
}

/** Asks `read` until `done` holds of its answer, or ten seconds pass, and gives the last answer. */
async function eventually<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  let value = await read();
  for (let waited = 0; !done(value) && waited < 10_000; waited += 250) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    value = await read();
  }
  return value;
}

const savedPage = (found: Answers['lookup']) => (found.state === 'saved' ? found.page : null);

const made = new Set<string>();

try {
  if (SHOTS !== null) await mkdir(SHOTS, { recursive: true });
  const extension = await extensionCopy(join(root, 'extension'), [
    `${MARFA}/*`,
    'http://127.0.0.1/*',
  ]);
  context = await launch(join(root, 'profile'), extension);
  const worker = await workerOf(context);
  const opener = await openPage(context, 'connect.html');

  const commands = await opener.evaluate(() => chrome.commands.getAll());
  const action = commands.find((each) => each.name === '_execute_action');
  check(
    'the toolbar shortcut opens the popup',
    action?.shortcut === '⇧⌘S' || action?.shortcut === 'Ctrl+Shift+S',
    JSON.stringify(commands),
  );

  const story = await context.newPage();
  await story.goto(`${SITE}/story`);
  const storyTab = await tabOf(opener, '/story');

  let before = context.pages();
  let page = await popup(context, storyTab);
  const connect = await opensAt(context, [...before, page], '/connect.html');
  check(
    'before connecting, the popup opens Connect and closes',
    connect !== null && (await closes(page)),
  );
  if (connect === null) throw new Error('The popup did not open Connect.');
  await connect.locator('#connect:not([hidden])').waitFor();
  await connect.fill('#address', new URL(MARFA).host);
  await approve(context, () => connect.click('#connect button[type=submit]'));
  await connect.locator('#connected:not([hidden])').waitFor({ timeout: 20_000 });
  await connect.close();
  check('connects to Marfa', true);

  const pdf = await context.newPage();
  await pdf.goto(`${SITE}/paper.pdf`);
  page = await popup(context, await tabOf(opener, '/paper.pdf'));
  await page.locator('[data-blocked]:not([hidden])').waitFor();
  check(
    'a page it can’t read says so, with no form',
    (await page.locator('[data-form]').isHidden()) &&
      (await page.locator('[data-blocked]').innerText()).includes('Can’t save this page.'),
  );
  await shoot(page, '12-popup-blocked');
  await page.close();
  await pdf.close();

  page = await popup(context, storyTab);
  await ready(page);
  await page
    .locator('[data-picture]:not([hidden])')
    .waitFor({ timeout: 5_000 })
    .catch(() => null);
  check(
    'the Ready form shows the page, its picture, its word count and the switch off',
    (await page.locator('[data-title]').innerText()) === 'The river in spring' &&
      (await page.locator('[data-site]').innerText()) === '127.0.0.1' &&
      (await page.locator('[data-picture]').isVisible()) &&
      (await page.locator('[data-words]').innerText()).endsWith('words') &&
      (await page.locator('[data-article]').getAttribute('aria-checked')) === 'false',
  );
  await shoot(page, '05-popup-ready');

  await page.fill('[data-note]', 'Read on the train');
  await page.click('[data-tag-input]');
  await page.keyboard.type('popup-e2e,');
  check(
    'a comma makes a tag chip',
    (await page.locator('.chip [data-chip-text]').allInnerTexts()).join() === 'popup-e2e',
  );
  const owned = await value(opener, { kind: 'tags' });
  const other = owned.find((each) => each.tag !== 'popup-e2e');
  if (other === undefined) {
    console.log('  (tag suggestions not checked: this Marfa has no tags yet)');
  } else {
    await page.keyboard.type(other.tag.slice(0, 3));
    const shown = page.locator('[data-suggestions]:not([hidden]) .mi');
    await shown.first().waitFor();
    check(
      'typing a tag suggests the owner’s tags',
      (await shown.allInnerTexts()).some((each) =>
        each.toLowerCase().includes(other.tag.slice(0, 3).toLowerCase()),
      ),
    );
    await shoot(page, '06-popup-tags');
    await page.keyboard.press('Escape');
    await page.fill('[data-tag-input]', '');
  }

  await page.click('[data-action="collection"]');
  await page.locator('[data-picker]:not([hidden])').waitFor();
  await shoot(page, '07-popup-collection');
  await page.click('[data-action="new-collection"]');
  const collectionName = `Popup test ${new Date().toISOString()}`;
  await page.keyboard.type(collectionName);
  await page.keyboard.press('Enter');
  check(
    'New Collection names a collection in place',
    (await page.locator('[data-collection]').innerText()) === collectionName &&
      (await page.locator('[data-picker]').isHidden()),
  );
  const kept = await draftOf(worker, storyTab);
  check('nothing is saved yet: the draft is kept for the tab', kept !== null, JSON.stringify(kept));
  check(
    'nothing is saved before Save',
    (await lookup(opener, storyTab, '/story')).state === 'ready',
  );

  await page.close();
  page = await popup(context, storyTab);
  await ready(page);
  check(
    'reopening the popup restores the draft',
    (await page.inputValue('[data-note]')) === 'Read on the train' &&
      (await page.locator('.chip [data-chip-text]').allInnerTexts()).join() === 'popup-e2e' &&
      (await page.locator('[data-collection]').innerText()) === collectionName,
  );

  await page.focus('[data-note]');
  await page.keyboard.press('Meta+Enter');
  await page.keyboard.press('Meta+Enter');
  await page.locator('[data-saved-now]:not([hidden])').waitFor();
  await page
    .locator('[data-popup]')
    .screenshot(SHOTS === null ? {} : { path: join(SHOTS, '08-popup-saved-now-light.png') });
  check('⌘↩ saves, and the popup closes about a second later', await closes(page));
  const first = await lookup(opener, storyTab, '/story');
  const firstId = first.state === 'saved' ? first.page.id : '';
  made.add(firstId);
  const collections = await value(opener, { kind: 'collections', query: collectionName });
  const collection = collections.find((each) => each.title === collectionName);
  if (collection !== undefined) made.add(collection.id);
  check(
    'one item saved, with the draft’s id, note, tags and new collection',
    first.state === 'saved' &&
      firstId === kept?.id &&
      first.page.note === 'Read on the train' &&
      first.page.tags.includes('popup-e2e') &&
      collection !== undefined &&
      first.page.collection === collection.id,
    JSON.stringify({ first, kept: kept?.id, collections }),
  );
  check('Save drops the draft', (await draftOf(worker, storyTab)) === null);

  page = await popup(context, storyTab);
  await saved(page);
  check(
    'a saved page opens filled, saved just now, with the trash and no Save',
    (await statusOf(page)) === 'Saved just now' &&
      (await page.inputValue('[data-note]')) === 'Read on the train' &&
      (await page.locator('[data-action="bin"]').isVisible()) &&
      (await page.locator('[data-action="save"]').isHidden()),
    await statusOf(page),
  );
  await shoot(page, '09-popup-already-saved');

  await page.selectOption('[data-tier]', 'feed');
  await page.locator('[data-status]', { hasText: /^Saved$/ }).waitFor();
  await page.fill('[data-note]', 'Read on the train, twice');
  await page.click('[data-title]');
  await page.waitForTimeout(1_500);
  let now = await lookup(opener, storyTab, '/story');
  check(
    'edits to a saved page reach Marfa as they are made',
    now.state === 'saved' &&
      now.page.tier === 'feed' &&
      now.page.note === 'Read on the train, twice',
    JSON.stringify(now),
  );

  await page.click('[data-article]');
  now = await eventually(
    () => lookup(opener, storyTab, '/story'),
    (found) => found.state === 'saved' && found.page.articleText,
  );
  check('Article text on saves the article', now.state === 'saved' && now.page.articleText);
  check(
    'Article text on over no other text offers no Undo',
    await page.locator('[data-action="undo-article"]').isHidden(),
  );
  await page.click('[data-article]');
  await page.locator('[data-action="undo-article"]:not([hidden])').waitFor();
  check(
    'Article text off says the text was removed',
    (await statusOf(page)) === 'Article text removed.',
  );
  await page.click('[data-action="undo-article"]');
  await page.locator('[data-action="undo-article"]').waitFor({ state: 'hidden' });
  await page.waitForTimeout(1_000);
  now = await lookup(opener, storyTab, '/story');
  check(
    'Undo puts the article text back',
    now.state === 'saved' &&
      now.page.articleText &&
      (await page.locator('[data-article]').getAttribute('aria-checked')) === 'true',
    JSON.stringify(now),
  );
  const remembered = await worker.evaluate(
    async () => (await chrome.storage.sync.get('articleText')).articleText,
  );
  check(
    'Undo remembers the Article text choice it puts back',
    remembered === true,
    String(remembered),
  );

  await page.click('[data-tag-input]');
  await page.keyboard.type('blur-e2e');
  await page.click('[data-title]');
  now = await eventually(
    () => lookup(opener, storyTab, '/story'),
    (found) => savedPage(found)?.tags.includes('blur-e2e') === true,
  );
  check(
    'a tag typed without Return or a comma is saved when the tag field loses focus',
    savedPage(now)?.tags.includes('blur-e2e') === true &&
      (await page.locator('.chip [data-chip-text]').allInnerTexts()).includes('blur-e2e'),
    JSON.stringify(now),
  );

  await page.click('[data-article]');
  await page.locator('[data-action="undo-article"]:not([hidden])').waitFor();
  await page.close();
  page = await popup(context, storyTab);
  await saved(page);
  await page.click('[data-article]');
  await page.click('[data-tag-input]');
  await page.keyboard.type('closing-e2e,');
  await page.close();
  now = await eventually(
    () => lookup(opener, storyTab, '/story'),
    (found) =>
      savedPage(found)?.articleText === true &&
      savedPage(found)?.tags.includes('closing-e2e') === true,
  );
  check(
    'Article text on and a tag added at once both reach Marfa when the popup closes at once',
    savedPage(now)?.articleText === true && savedPage(now)?.tags.includes('closing-e2e') === true,
    JSON.stringify(now),
  );

  page = await popup(context, storyTab);
  await saved(page);
  await page.click('[data-note]');
  await page.keyboard.type(' Closed fast.');
  await page.close();
  now = await eventually(
    () => lookup(opener, storyTab, '/story'),
    (found) => savedPage(found)?.note.endsWith('Closed fast.') === true,
  );
  check(
    'a note typed just before the popup closes reaches Marfa',
    savedPage(now)?.note.endsWith('Closed fast.') === true,
    JSON.stringify(now),
  );
  page = await popup(context, storyTab);
  await saved(page);

  const height = (await page.locator('[data-popup]').boundingBox())?.height ?? 0;
  await page.click('[data-action="bin"]');
  await page.locator('[data-binned]:not([hidden])').waitFor();
  check(
    'Move to Bin says so, and the popup keeps its size',
    (await page.locator('[data-binned-words]').innerText()) === 'Moved to the bin.' &&
      Math.abs(((await page.locator('[data-popup]').boundingBox())?.height ?? 0) - height) < 1,
  );
  await shoot(page, '10-popup-binned');
  check('the page is in the Bin', (await lookup(opener, storyTab, '/story')).state === 'binned');
  await page.click('[data-action="undo-bin"]');
  await saved(page);
  now = await lookup(opener, storyTab, '/story');
  check('Undo brings the page back', now.state === 'saved' && now.page.id === firstId);

  await context.setOffline(true);
  await page.click('[data-action="bin"]');
  const binRefused = await page
    .locator('[data-problem]:not([hidden])')
    .waitFor({ timeout: 15_000 })
    .then(() => true)
    .catch(() => false);
  check(
    'Move to Bin refused offers Try Again, ready to press',
    binRefused && (await page.locator('[data-action="problem"]').isEnabled()),
  );
  await context.setOffline(false);
  if (binRefused) {
    await page.click('[data-action="problem"]');
    await page.locator('[data-binned]:not([hidden])').waitFor();
    check(
      'Try Again moves the page to the Bin',
      (await lookup(opener, storyTab, '/story')).state === 'binned',
    );
    await page.click('[data-action="undo-bin"]');
    await saved(page);
  }

  await page.click('[data-action="bin"]');
  await page.locator('[data-binned]:not([hidden])').waitFor();
  await page.close();
  page = await popup(context, storyTab);
  await ready(page);
  check(
    'a page only in the Bin opens Ready, with Restore',
    await page.locator('[data-in-bin]').isVisible(),
  );
  await shoot(page, 'popup-in-the-bin');
  await page.click('[data-action="restore"]');
  await saved(page);
  now = await lookup(opener, storyTab, '/story');
  check('Restore brings the binned page back', now.state === 'saved' && now.page.id === firstId);

  await page.click('[data-action="bin"]');
  await page.locator('[data-binned]:not([hidden])').waitFor();
  await page.close();
  page = await popup(context, storyTab);
  await ready(page);
  await page.click('[data-action="save"]');
  await page.locator('[data-saved-now]:not([hidden])').waitFor();
  await page.mouse.move(40, 40);
  await page.mouse.move(60, 60);
  await saved(page);
  check('moving the pointer keeps the popup open after Save', !(await closes(page, 2_000)));
  now = await lookup(opener, storyTab, '/story');
  const secondId = now.state === 'saved' ? now.page.id : '';
  made.add(secondId);
  check(
    'saving again after the Bin makes a new item, not the binned one',
    now.state === 'saved' && secondId !== firstId,
    JSON.stringify(now),
  );

  if (ADMIN_KEY === null) {
    console.log('  (a page deleted elsewhere not checked: set MARFA_E2E_ADMIN_KEY to check it)');
  } else {
    await purge([secondId]);
    made.delete(secondId);
    await page.fill('[data-note]', 'Kept after a delete');
    await page.selectOption('[data-tier]', 'feed');
    await ready(page);
    check(
      'a saved page deleted elsewhere goes back to Ready, keeping the form',
      (await page.inputValue('[data-note]')) === 'Kept after a delete' &&
        (await page.locator('[data-tier-label]').innerText()) === 'Feed',
    );
  }
  await page.close();

  if (ADMIN_KEY === null) {
    console.log('  (a page saved elsewhere not checked: set MARFA_E2E_ADMIN_KEY to check it)');
  } else {
    // Another device saves the page, as the phone's share sheet would.
    const saveElsewhere = async (path: string) => {
      const response = await admin('/items', {
        method: 'POST',
        body: JSON.stringify({
          type: 'core.bookmark',
          properties: {
            url: `${SITE}${path}`,
            title: 'Saved elsewhere',
            notes: 'Saved on the phone.',
          },
          tier: 'library',
          tags: ['popup-phone'],
        }),
      });
      if (!response.ok) throw new Error(`Saving elsewhere failed: ${await response.text()}`);
      const { item } = (await response.json()) as { item: { id: string } };
      made.add(item.id);
      return item.id;
    };
    const merged = (found: Answers['lookup'], id: string, note: string, tag: string) =>
      found.state === 'saved' &&
      found.page.id === id &&
      found.page.note === `Saved on the phone.\n\n${note}` &&
      found.page.tags.includes('popup-phone') &&
      found.page.tags.includes(tag);

    const away = await context.newPage();
    await away.goto(`${SITE}/saved-elsewhere`);
    const awayTab = await tabOf(opener, '/saved-elsewhere');
    page = await popup(context, awayTab);
    await ready(page);
    await page.fill('[data-note]', 'Typed in the popup');
    await page.click('[data-tag-input]');
    await page.keyboard.type('popup-merge,');
    const awayId = await saveElsewhere('/saved-elsewhere');
    await page.click('[data-action="save"]');
    await saved(page);
    await eventually(
      () => statusOf(page),
      (status) => status === 'Added to the saved page.',
    );
    check(
      'Save on a page saved elsewhere meanwhile says it added to it, and stays open',
      (await statusOf(page)) === 'Added to the saved page.' && !(await closes(page, 2_000)),
      await statusOf(page),
    );
    check(
      'and the saved page keeps its note and tags, with the draft’s added',
      merged(
        await lookup(opener, awayTab, '/saved-elsewhere'),
        awayId,
        'Typed in the popup',
        'popup-merge',
      ),
      JSON.stringify(await lookup(opener, awayTab, '/saved-elsewhere')),
    );
    check(
      'the form shows both notes',
      (await page.inputValue('[data-note]')) === 'Saved on the phone.\n\nTyped in the popup',
    );
    await page.close();
    await away.close();

    const later = await context.newPage();
    await later.goto(`${SITE}/saved-later`);
    const laterTab = await tabOf(opener, '/saved-later');
    page = await popup(context, laterTab);
    await ready(page);
    await page.fill('[data-note]', 'Typed before closing');
    await eventually(
      () => draftOf(worker, laterTab),
      (kept) => kept?.note === 'Typed before closing',
    );
    await page.close();
    const laterId = await saveElsewhere('/saved-later');
    page = await popup(context, laterTab);
    await ready(page);
    await page.locator('[data-elsewhere]:not([hidden])').waitFor();
    check(
      'reopened on a page saved elsewhere since, the popup keeps the draft and says Save adds it',
      (await page.inputValue('[data-note]')) === 'Typed before closing' &&
        (await page.locator('[data-elsewhere]').innerText()) === 'Already saved. Save adds to it.',
    );
    await shoot(page, 'popup-saved-elsewhere');
    await page.click('[data-action="save"]');
    await saved(page);
    check(
      'and Save adds the draft to it',
      merged(
        await lookup(opener, laterTab, '/saved-later'),
        laterId,
        'Typed before closing',
        'popup-phone',
      ),
      JSON.stringify(await lookup(opener, laterTab, '/saved-later')),
    );
    await page.close();
    await later.close();

    const plainly = await context.newPage();
    await plainly.goto(`${SITE}/saved-plainly`);
    const plainlyTab = await tabOf(opener, '/saved-plainly');
    page = await popup(context, plainlyTab);
    await ready(page);
    await page.close();
    await saveElsewhere('/saved-plainly');
    page = await popup(context, plainlyTab);
    await saved(page);
    check(
      'with nothing typed, the popup opens on the page saved elsewhere',
      (await page.locator('[data-elsewhere]').isHidden()) &&
        (await page.inputValue('[data-note]')) === 'Saved on the phone.',
    );
    await page.close();
    await plainly.close();
  }

  const plain = await context.newPage();
  await plain.goto(`${SITE}/plain`);
  const plainTab = await tabOf(opener, '/plain');
  page = await popup(context, plainTab);
  await ready(page);
  const bare = [
    await page.locator('[data-no-pic]').isVisible(),
    await page.locator('[data-words]').isHidden(),
    await page.locator('[data-article]').isDisabled(),
    (await page.locator('[data-title]').innerText()).startsWith('A very long title'),
  ];
  check(
    'a page with no picture and no article shows the placeholder, no word count and the switch off',
    bare.every(Boolean),
    JSON.stringify(bare),
  );

  await context.setOffline(true);
  await page.click('[data-action="save"]');
  const unreachable = await page
    .locator('[data-problem]:not([hidden])')
    .waitFor({ timeout: 15_000 })
    .then(() => true)
    .catch(() => false);
  check(
    'an unreachable Marfa keeps the form, with Try Again',
    unreachable &&
      (await page.locator('[data-problem-words]').innerText()) === 'Can’t connect to your Marfa' &&
      (await page.locator('[data-action="problem"]').innerText()) === 'Try Again',
  );
  if (unreachable) await shoot(page, '11-popup-offline');
  await context.setOffline(false);
  if (unreachable) {
    await page.click('[data-action="problem"]');
    await page.locator('[data-saved-now]:not([hidden])').waitFor();
    await page.mouse.move(30, 30);
    await saved(page);
    now = await lookup(opener, plainTab, '/plain');
    if (now.state === 'saved') made.add(now.page.id);
    check('Try Again saves the page', now.state === 'saved');
  }
  await page.close();

  await plain.goto(`${SITE}/plain-typing`);
  const typingTab = await tabOf(opener, '/plain-typing');
  let held = 0;
  await context.route(`${MARFA}/items`, async (route) => {
    if (route.request().method() === 'POST') {
      held++;
      await new Promise((resolve) => setTimeout(resolve, 1_500));
    }
    await route.continue();
  });
  page = await popup(context, typingTab);
  await ready(page);
  await page.fill('[data-note]', 'Before Save');
  await page.click('[data-action="save"]');
  await page.locator('[data-save-label]', { hasText: 'Saving…' }).waitFor();
  await page.fill('[data-note]', 'Typed while saving');
  await page.selectOption('[data-tier]', 'feed');
  await saved(page);
  const typed = [
    await page.inputValue('[data-note]'),
    await page.locator('[data-tier-label]').innerText(),
  ];
  now = await eventually(
    () => lookup(opener, typingTab, '/plain-typing'),
    (found) => savedPage(found)?.note === 'Typed while saving' && savedPage(found)?.tier === 'feed',
  );
  if (now.state === 'saved') made.add(now.page.id);
  check(
    'what is typed while saving stays in the form and reaches Marfa',
    held > 0 &&
      typed.join() === 'Typed while saving,Feed' &&
      savedPage(now)?.note === 'Typed while saving' &&
      savedPage(now)?.tier === 'feed',
    JSON.stringify({ held, typed, now }),
  );
  await context.unrouteAll();
  await page.close();

  await plain.goto(`${SITE}/plain-two`);
  const twoTab = await tabOf(opener, '/plain-two');
  page = await popup(context, twoTab);
  await ready(page);
  await page.fill('[data-note]', 'Never saved');
  await page.waitForTimeout(300);
  check('typing keeps a draft', (await draftOf(worker, twoTab)) !== null);
  const closing = closes(page);
  await plain.goto(`${SITE}/plain-three`);
  check('the popup closes when its tab goes to another page', await closing);
  await plain.waitForTimeout(500);
  check('going to another page drops the draft', (await draftOf(worker, twoTab)) === null);

  await setStatus(worker, 'lapsed');
  page = await popup(context, twoTab);
  await page.locator('[data-problem]:not([hidden])').waitFor();
  check(
    'a lapsed sign-in offers Sign In Again',
    (await page.locator('[data-problem-words]').innerText()) === 'Your sign-in to Marfa ended' &&
      (await page.locator('[data-action="problem"]').innerText()) === 'Sign In Again',
  );
  await shoot(page, 'popup-lapsed');
  before = context.pages();
  await page.click('[data-action="problem"]');
  const again = await opensAt(context, before, '/connect.html');
  check('Sign In Again opens Connect', again !== null);
  await again?.close();
  await setStatus(worker, 'connected');

  for (const id of made) {
    await value(opener, { kind: 'bin', tabId: storyTab, address: `${SITE}/story`, id }).catch(
      () => null,
    );
  }

  const settings = await openPage(context, 'settings.html');
  await settings.click('[data-action="disconnect"]');
  await settings.locator('[data-note]:not(:empty)').waitFor();
  const note = await settings.locator('[data-note]').innerText();
  check('Disconnect revokes the app at Marfa', note.startsWith('Disconnected. Your Marfa'), note);
} finally {
  await context?.close();
  site.close();
  await rm(root, { recursive: true, force: true });
}

report();
