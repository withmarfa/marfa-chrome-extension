// Highlights through the built extension, into a real Marfa, from Chromium: ⌃⇧H and the menu's Highlight on pages
// not saved yet and saved, popup Save with a selection, a long article and a page that repeats a passage, the
// popup's list, a content script's own messages and forged ones, Move to Bin, Undo and Restore with a page's
// highlights, and a highlight Marfa refuses while its page saves. Run `pnpm build`, then
// `pnpm test:e2e:highlight` with the same settings as `pnpm test:e2e` (e2e/README.md).
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BrowserContext, Page, Worker } from 'playwright';
import type { browser } from 'wxt/browser';
import type { Highlight } from '../lib/highlights.ts';
import type { Answers, Reply } from '../lib/messages.ts';
import type { Selection } from '../lib/selection.ts';
import { uuidv7 } from '../lib/uuid.ts';
import {
  approve,
  check,
  clearPill,
  click,
  extensionCopy,
  itemOf,
  launch,
  listen,
  made,
  MARFA,
  openPage,
  pill,
  popup,
  portOf,
  report,
  value,
  watch,
  workerOf,
} from './browser.ts';
import { paints, until } from './page-parts.ts';

declare const chrome: typeof browser;

const SHOTS = process.env.MARFA_E2E_SCREENSHOTS ?? null;
const REPEATED = 'The water will rise, and the water will fall.';
const PARAGRAPHS = 400;

function article(): string {
  const parts: string[] = [];
  for (let n = 1; n <= PARAGRAPHS; n++) {
    if (n % 25 === 1) parts.push(`<h2>Part ${String((n - 1) / 25 + 1)}</h2>`);
    parts.push(
      `<p id="p${String(n)}">Paragraph ${String(n)} begins here. The tide came in <em>slowly</em> over the ` +
        `flats,<br>and the birds <a href="#p${String(n)}">lifted together</a> before the water reached the ` +
        `boats &amp; the&nbsp;nets${n % 7 === 0 ? ' 🌊' : ''}. It ends at ${String(n)}.</p>`,
    );
  }
  return parts.join('\n');
}

const PAGES: Record<string, string> = {
  '/long': `<title>The tide on the flats</title><meta name="author" content="Ada Lovelace">
<style>body { font: 16px/1.5 Georgia, serif; max-width: 640px; margin: 40px auto; }</style>
</head><body><script>window.pageViews = 1;</script><article><h1>The tide on the flats</h1>
${article()}</article>`,
  '/repeated': `<title>What the river said</title></head><body><article><h1>What the river said</h1>
<p>First, the town said: ${REPEATED}</p><p>Then nobody spoke for a while.</p>
<p>Later, the mayor said: ${REPEATED}</p><p>The bridge was closed that night.</p>
<p>At last, the river said: ${REPEATED}</p></article>`,
  '/fresh': `<title>A form and some text</title></head><body><h1>A form and some text</h1>
<p>Some words to read before the form.</p><input id="field" value="A word in a field">
<div id="editable" contenteditable="true">Words someone is writing.</div>`,
  '/menu': `<title>From the menu</title></head><body><p>The menu saves this sentence with its page.</p>`,
  '/with-popup': `<title>Saved from the popup</title></head><body><article><h1>Saved from the popup</h1>
<p>A passage chosen before the toolbar button was clicked.</p><p>And one more line.</p></article>`,
  '/refused': `<title>Highlight refused</title></head><body><p>The page saves, but Marfa refuses this.</p>`,
  '/refused-popup': `<title>Highlight refused in the popup</title></head><body>
<p>The popup saves the page, but Marfa refuses this at first.</p>`,
  '/unsaved': `<title>Never saved</title></head><body><p>Nobody saves this page.</p>`,
  '/paper.pdf': `<title>A paper</title></head><body><p>A paper.</p>`,
};

const root = await mkdtemp(join(tmpdir(), 'marfa-chrome-e2e-highlight-'));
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
let context: BrowserContext | undefined;

async function tabOf(context: BrowserContext, worker: Worker, path: string) {
  const page = await context.newPage();
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.goto(`${SITE}${path}`);
  const tabId = await worker.evaluate(async (address) => {
    const tabs = await chrome.tabs.query({});
    return tabs.find((each) => each.url === address)?.id ?? -1;
  }, `${SITE}${path}`);
  return { page, tabId };
}

/**
 * Presses ⌃⇧H in the worker, as Chrome does once the owner presses it. `url` stands in for the address that the
 * `activeTab` a real press grants would show on a page the extension has no access to.
 */
async function command(worker: Worker, tabId: number, url?: string): Promise<void> {
  await worker.evaluate(
    async ({ tabId, url }) => {
      const tab = await chrome.tabs.get(tabId);
      const event = chrome.commands.onCommand as unknown as {
        dispatch: (command: string, tab: unknown) => void;
      };
      event.dispatch('highlight-selection', url === undefined ? tab : { ...tab, url });
    },
    { tabId, url },
  );
}

/** The body's text as Marfa's anchor counts it: each text node, and each `<br>` as a space. */
async function counted(page: Page): Promise<string> {
  return page.evaluate(() => {
    let text = '';
    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
    );
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      if (node.nodeType === Node.TEXT_NODE) text += node.nodeValue ?? '';
      else if ((node as Element).localName === 'br') text += ' ';
    }
    return text;
  });
}

interface Passage {
  from: string;
  to?: string;
  nth?: number;
}

/** Where a passage starts in `text`, and its words: from the `nth` `from` to the end of the next `to`. */
function find(
  text: string,
  { from, to = from, nth = 0 }: Passage,
): { start: number; exact: string } {
  let start = -1;
  for (let found = 0; found <= nth; found++) start = text.indexOf(from, start + 1);
  const end = text.indexOf(to, start) + to.length;
  return { start, exact: text.slice(start, end) };
}

/** Selects a passage in the page, as the owner does with the pointer. */
async function select(page: Page, passage: Passage): Promise<void> {
  await page.evaluate(({ from, to = from, nth = 0 }) => {
    const nodes: { node: Node; start: number }[] = [];
    let text = '';
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      nodes.push({ node, start: text.length });
      text += node.nodeValue ?? '';
    }
    let start = -1;
    for (let found = 0; found <= nth; found++) start = text.indexOf(from, start + 1);
    if (start === -1) throw new Error(`The page has no “${from}”.`);
    const end = text.indexOf(to, start) + to.length;
    const first = nodes.findLast((each) => each.start <= start);
    const last = nodes.findLast((each) => each.start < end);
    if (first === undefined || last === undefined) throw new Error('No text to select.');
    const range = document.createRange();
    range.setStart(first.node, start - first.start);
    range.setEnd(last.node, end - last.start);
    const selection = getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  }, passage);
}

/** Whether a highlight's anchor names the passage where it stands in `text`, with its words either side. */
function anchoredAt(text: string, highlight: Highlight | undefined, start: number): boolean {
  const anchor = highlight?.anchor;
  if (anchor === undefined || anchor === null || anchor.start !== start) return false;
  const end = start + anchor.exact.length;
  return (
    text.slice(start, end) === anchor.exact &&
    text.slice(start - anchor.prefix.length, start) === anchor.prefix &&
    text.slice(end, end + anchor.suffix.length) === anchor.suffix
  );
}

/**
 * Sends a message as a content script in the tab's top frame, from the extension's isolated world, so Chrome sets
 * `sender.tab` and `sender.url` as it does for the content script that will send it.
 */
async function fromPage(
  worker: Worker,
  tabId: number,
  message: Record<string, unknown>,
): Promise<Reply<'page-highlights'> | null> {
  return worker.evaluate(
    async ({ tabId, message }) => {
      const [ran] = await chrome.scripting.executeScript({
        target: { tabId },
        world: 'ISOLATED',
        func: async (message: Record<string, unknown>) => {
          try {
            return ((await chrome.runtime.sendMessage(message)) as unknown) ?? null;
          } catch {
            return null;
          }
        },
        args: [message],
      });
      return (ran?.result ?? null) as Reply<'page-highlights'> | null;
    },
    { tabId, message },
  );
}

/** The worker's answer to a content script's message, or `null` when it refused or didn't answer. */
async function answered(
  worker: Worker,
  tabId: number,
  message: Record<string, unknown>,
): Promise<unknown> {
  const reply = await fromPage(worker, tabId, message);
  return reply?.ok === true ? reply.value : null;
}

/** The page's selection as the extension reads it. */
async function selectionIn(worker: Worker, tabId: number): Promise<Selection> {
  return worker.evaluate(async (tabId) => {
    const [ran] = await chrome.scripting.executeScript({
      target: { tabId },
      files: ['/page-selection.js'],
    });
    return ran?.result as Selection;
  }, tabId);
}

/** Makes Marfa refuse each new highlight the worker sends, as an unreachable Marfa would, until set back. */
async function refuseHighlights(worker: Worker, refuse: boolean): Promise<void> {
  await worker.evaluate(
    ({ marfa, refuse }) => {
      const scope = globalThis as unknown as { refusing?: boolean };
      if (scope.refusing === undefined) {
        const original = globalThis.fetch;
        globalThis.fetch = async (input, init) => {
          const request = input instanceof Request ? input.clone() : new Request(input, init);
          if (
            scope.refusing === true &&
            request.method === 'POST' &&
            request.url === `${marfa}/items`
          ) {
            const body = (await request.json()) as { type?: string };
            if (body.type === 'core.highlight') return new Response(null, { status: 503 });
          }
          return original(input, init);
        };
      }
      scope.refusing = refuse;
    },
    { marfa: MARFA, refuse },
  );
}

async function savedId(opener: Page, tabId: number, path: string): Promise<string | null> {
  const found = await value(opener, {
    kind: 'lookup',
    tabId,
    page: { address: `${SITE}${path}`, canonical: null },
  });
  return found.state === 'saved' ? found.page.id : null;
}

async function highlightsOf(opener: Page, pageId: string | null): Promise<Highlight[]> {
  return pageId === null ? [] : value(opener, { kind: 'highlights', pageId });
}

async function statesOf(worker: Worker, ids: string[]): Promise<string[]> {
  return Promise.all(ids.map(async (id) => (await itemOf(worker, id)).state));
}

/** Saves the popup with its list, light and dark. */
async function shoot(page: Page, name: string): Promise<void> {
  if (SHOTS === null) return;
  const box = page.locator('[data-popup]');
  await box.screenshot({ path: join(SHOTS, `${name}-light.png`) });
  await page.emulateMedia({ colorScheme: 'dark' });
  await box.screenshot({ path: join(SHOTS, `${name}-dark.png`) });
  await page.emulateMedia({ colorScheme: 'light' });
}

const saved = (page: Page) => page.locator('[data-status]:not([hidden])').waitFor();
const binned: { tabId: number; path: string; id: string }[] = [];

try {
  if (SHOTS !== null) await mkdir(SHOTS, { recursive: true });
  const extension = await extensionCopy(join(root, 'extension'), [
    `${MARFA}/*`,
    'http://127.0.0.1/*',
  ]);
  context = await launch(join(root, 'profile'), extension);
  const worker = await workerOf(context);

  const connect = await openPage(context, 'connect.html');
  await connect.locator('#connect:not([hidden])').waitFor();
  await connect.fill('#address', new URL(MARFA).host);
  await approve(context, () => connect.click('#connect button[type=submit]'));
  await connect.locator('#connected:not([hidden])').waitFor({ timeout: 20_000 });
  await connect.close();
  check('connects to Marfa', true);
  await watch(worker);
  const opener = await openPage(context, 'settings.html');

  // ⌃⇧H with nothing to highlight.
  const fresh = await tabOf(context, worker, '/fresh');
  await command(worker, fresh.tabId);
  check(
    '⌃⇧H with nothing selected says so',
    (await pill(fresh.page)) === 'Select text to highlight',
  );
  await clearPill(fresh.page);
  await fresh.page.focus('#field');
  await fresh.page.evaluate(() => {
    document.querySelector<HTMLInputElement>('#field')?.select();
  });
  await command(worker, fresh.tabId);
  check(
    '⌃⇧H on words in a field says it can’t highlight them',
    (await pill(fresh.page)) === 'Can’t highlight text you’re editing',
  );
  await clearPill(fresh.page);
  await fresh.page.focus('#editable');
  await select(fresh.page, { from: 'Words someone is writing.' });
  await command(worker, fresh.tabId);
  check(
    '⌃⇧H on words being edited on the page says the same',
    (await pill(fresh.page)) === 'Can’t highlight text you’re editing',
  );
  await clearPill(fresh.page);
  const pdf = await tabOf(context, worker, '/paper.pdf');
  await command(worker, pdf.tabId);
  check('⌃⇧H on a PDF says it can’t save it', (await pill(pdf.page)) === 'Can’t save this page');
  const internal = await context.newPage();
  await internal.goto('chrome://version');
  await internal.bringToFront();
  const internalTab = await worker.evaluate(
    async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.id ?? -1,
  );
  await command(worker, internalTab, 'chrome://version/');
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  check(
    '⌃⇧H on a page Chrome keeps from extensions does nothing, and nothing above is saved',
    (await made(worker)).length === 0,
    JSON.stringify(await made(worker)),
  );
  await internal.close();

  // ⌃⇧H on a page not saved yet, on the last of three passages that read the same.
  const repeated = await tabOf(context, worker, '/repeated');
  const third = { from: REPEATED, nth: 2 };
  await select(repeated.page, third);
  await command(worker, repeated.tabId);
  check(
    '⌃⇧H on a page not saved yet saves both, and says Saved',
    (await pill(repeated.page)) === 'Saved',
  );
  const repeatedId = await savedId(opener, repeated.tabId, '/repeated');
  if (repeatedId !== null)
    binned.push({ tabId: repeated.tabId, path: '/repeated', id: repeatedId });
  let text = await counted(repeated.page);
  let found = await highlightsOf(opener, repeatedId);
  check(
    'the highlight is the third passage, told apart from the others by the words before it',
    found.length === 1 &&
      found[0]?.anchor?.exact === REPEATED &&
      found[0].anchor.prefix.endsWith('At last, the river said: ') &&
      anchoredAt(text, found[0], find(text, third).start),
    JSON.stringify(found),
  );
  const repeatedHighlight = found[0]?.id ?? '';
  const [pageItem, highlightItem] = await Promise.all([
    itemOf(worker, repeatedId ?? ''),
    itemOf(worker, repeatedHighlight),
  ]);
  check(
    'it is a Highlight on the same tier as its page, excerpt of it, in yellow',
    highlightItem.type === 'core.highlight' &&
      highlightItem.tier === pageItem.tier &&
      highlightItem.edges?.['excerpt-of']?.data[0]?.to_id === repeatedId &&
      highlightItem.properties.color === 'yellow',
    JSON.stringify(highlightItem).slice(0, 600),
  );
  await clearPill(repeated.page);

  // The menu's Highlight on a long article, not saved yet, then saved.
  const long = await tabOf(context, worker, '/long');
  const deep = { from: 'Paragraph 350 begins', to: 'It ends at 351.' };
  await select(long.page, deep);
  let before = (await made(worker)).length;
  await click(worker, long.tabId, { menuItemId: 'highlight', selectionText: 'Paragraph 350' });
  check(
    'Highlight from the menu on a long article says Saved',
    (await pill(long.page)) === 'Saved',
  );
  check('it made the page and the highlight', (await made(worker)).length - before === 2);
  const longId = await savedId(opener, long.tabId, '/long');
  if (longId !== null) binned.push({ tabId: long.tabId, path: '/long', id: longId });
  text = await counted(long.page);
  found = await highlightsOf(opener, longId);
  const deepAt = find(text, deep);
  check(
    'a passage across two paragraphs, a line break, a link and a no-break space is anchored where it is',
    found.length === 1 &&
      found[0]?.anchor?.exact === deepAt.exact &&
      deepAt.exact.includes('\u00a0') &&
      anchoredAt(text, found[0], deepAt.start),
    JSON.stringify(found[0]?.anchor ?? null).slice(0, 300),
  );
  const markdown = found[0]?.text ?? '';
  check(
    'its text keeps the passage’s emphasis and link as Markdown',
    /[_*]slowly[_*]/.test(markdown) && markdown.includes(`[lifted together](${SITE}/long#p350)`),
    markdown.slice(0, 300),
  );
  await clearPill(long.page);

  const emoji = { from: 'Paragraph 126 begins', to: 'It ends at 126.' };
  await select(long.page, emoji);
  before = (await made(worker)).length;
  await click(worker, long.tabId, { menuItemId: 'highlight', selectionText: 'Paragraph 126' });
  check(
    'Highlight from the menu on the saved page says Saved',
    (await pill(long.page)) === 'Saved',
  );
  check('and makes the highlight alone', (await made(worker)).length - before === 1);
  found = await highlightsOf(opener, longId);
  check(
    'the popup’s list has both, in page order, the one with an emoji anchored where it is',
    found.length === 2 &&
      found[0]?.anchor?.exact.includes('🌊') === true &&
      anchoredAt(text, found[0], find(text, emoji).start),
    JSON.stringify(found.map((each) => each.anchor)),
  );
  await clearPill(long.page);

  // A menu click on another page that isn't saved yet.
  const menu = await tabOf(context, worker, '/menu');
  await select(menu.page, { from: 'The menu saves this sentence' });
  await click(worker, menu.tabId, { menuItemId: 'highlight', selectionText: 'The menu' });
  check(
    'Highlight from the menu on a page not saved yet says Saved',
    (await pill(menu.page)) === 'Saved',
  );
  const menuId = await savedId(opener, menu.tabId, '/menu');
  if (menuId !== null) binned.push({ tabId: menu.tabId, path: '/menu', id: menuId });
  check('and saves both', (await highlightsOf(opener, menuId)).length === 1);

  // The popup's Save with a selection.
  const withPopup = await tabOf(context, worker, '/with-popup');
  await select(withPopup.page, { from: 'A passage chosen', to: 'was clicked.' });
  let page = await popup(context, withPopup.tabId);
  await page.locator('[data-action="save"]:not([hidden]):not([disabled])').waitFor();
  await page.click('[data-action="save"]');
  await page.locator('[data-saved-now]:not([hidden])').waitFor();
  await page.mouse.move(40, 40);
  await page.mouse.move(60, 60);
  await saved(page);
  const withPopupId = await savedId(opener, withPopup.tabId, '/with-popup');
  if (withPopupId !== null)
    binned.push({ tabId: withPopup.tabId, path: '/with-popup', id: withPopupId });
  found = await highlightsOf(opener, withPopupId);
  check(
    'popup Save with a selection saves the page and the selection as its highlight',
    found.length === 1 &&
      found[0]?.anchor?.exact === 'A passage chosen before the toolbar button was clicked.',
    JSON.stringify(found),
  );
  await page
    .locator('[data-highlights]:not([hidden])')
    .waitFor({ timeout: 5_000 })
    .catch(() => undefined);
  check(
    'and lists it under the form',
    (await page.locator('[data-highlight-count]').innerText()) === '1',
  );
  await page.close();

  // The popup's list.
  page = await popup(context, long.tabId);
  await saved(page);
  await page.locator('[data-highlights]:not([hidden])').waitFor({ timeout: 5_000 });
  const passages = await page.locator('.highlight .passage').allInnerTexts();
  check(
    'the popup lists the page’s highlights, in page order, with their count',
    (await page.locator('[data-highlight-count]').innerText()) === '2' &&
      passages.length === 2 &&
      passages[0]?.startsWith('Paragraph 126 begins') === true &&
      passages[1]?.startsWith('Paragraph 350 begins') === true,
    JSON.stringify(passages),
  );
  await page.close();

  // A content script's own messages.
  const listed = (await answered(worker, long.tabId, {
    kind: 'page-highlights',
  })) as Answers['page-highlights'] | null;
  check(
    'a content script gets its page’s highlights',
    listed?.saved === true && listed.highlights.length === 2,
    JSON.stringify(listed).slice(0, 200),
  );
  const [first, second] = await highlightsOf(opener, longId);
  const firstId = first?.id ?? '';
  await answered(worker, long.tabId, {
    kind: 'change-highlight',
    id: firstId,
    change: { field: 'color', color: 'blue' },
  });
  await answered(worker, long.tabId, {
    kind: 'change-highlight',
    id: firstId,
    change: { field: 'note', note: 'Worth reading again' },
  });
  found = await highlightsOf(opener, longId);
  check(
    'it changes a highlight’s color and note',
    found[0]?.color === 'blue' && found[0].note === 'Worth reading again',
    JSON.stringify(found[0]).slice(0, 300),
  );
  const deleted = second?.id ?? '';
  const gone = await answered(worker, long.tabId, { kind: 'delete-highlight', id: deleted });
  check(
    'it deletes a highlight, which goes to the Bin',
    gone === null &&
      (await highlightsOf(opener, longId)).length === 1 &&
      (await itemOf(worker, deleted)).state === 'trashed',
  );
  await select(long.page, { from: 'Paragraph 200 begins', to: 'It ends at 200.' });
  const selection = await selectionIn(worker, long.tabId);
  const newId = uuidv7();
  const added = (await answered(worker, long.tabId, {
    kind: 'add-highlight',
    highlight: {
      id: newId,
      quote: selection.quote,
      text: 'text' in selection ? selection.text : '',
      color: 'green',
    },
  })) as Highlight | null;
  const again = (await answered(worker, long.tabId, {
    kind: 'add-highlight',
    highlight: {
      id: newId,
      quote: selection.quote,
      text: 'text' in selection ? selection.text : '',
      color: 'green',
    },
  })) as Highlight | null;
  check(
    'it adds a highlight, and adding it again answers the same one',
    added?.id === newId &&
      added.color === 'green' &&
      again?.id === newId &&
      (await highlightsOf(opener, longId)).length === 2,
    JSON.stringify({ added, again }).slice(0, 300),
  );

  // Forged messages from a content script.
  before = (await made(worker)).length;
  const otherChange = await fromPage(worker, long.tabId, {
    kind: 'change-highlight',
    id: repeatedHighlight,
    change: { field: 'color', color: 'pink' },
  });
  check(
    'a content script can’t change another page’s highlight',
    otherChange?.ok === false &&
      (await itemOf(worker, repeatedHighlight)).properties.color === 'yellow',
    JSON.stringify(otherChange),
  );
  const otherDelete = await fromPage(worker, long.tabId, {
    kind: 'delete-highlight',
    id: repeatedHighlight,
  });
  const pageDelete = await fromPage(worker, long.tabId, {
    kind: 'delete-highlight',
    id: longId ?? '',
  });
  check(
    'nor delete another page’s highlight, or its own page',
    otherDelete?.ok === false &&
      pageDelete?.ok === false &&
      (await statesOf(worker, [repeatedHighlight, longId ?? ''])).join() === 'active,active',
    JSON.stringify({ otherDelete, pageDelete }),
  );
  const unsaved = await tabOf(context, worker, '/unsaved');
  await select(unsaved.page, { from: 'Nobody saves this page.' });
  const unsavedSelection = await selectionIn(worker, unsaved.tabId);
  const onUnsaved = await fromPage(worker, unsaved.tabId, {
    kind: 'add-highlight',
    highlight: { id: uuidv7(), quote: unsavedSelection.quote, text: 'Nobody saves this page.' },
  });
  check(
    'nor add a highlight on a page that isn’t saved',
    onUnsaved?.ok === false && (await made(worker)).length === before,
    JSON.stringify(onUnsaved),
  );
  const named = (await answered(worker, long.tabId, {
    kind: 'page-highlights',
    address: `${SITE}/repeated`,
    pageId: repeatedId,
  })) as Answers['page-highlights'] | null;
  check(
    'a page named in the message is ignored: the page is the one the script is in',
    named?.saved === true && named.highlights.every((each) => each.id !== repeatedHighlight),
    JSON.stringify(named).slice(0, 200),
  );
  const notForPages = await Promise.all(
    [
      { kind: 'highlights', pageId: repeatedId },
      { kind: 'bin', tabId: long.tabId, address: `${SITE}/long`, id: longId },
      { kind: 'status' },
    ].map((message) => fromPage(worker, long.tabId, message)),
  );
  check(
    'and the popup’s own messages go unanswered',
    notForPages.every((reply) => reply === null),
    JSON.stringify(notForPages),
  );

  // Move to Bin, Undo and Restore, each one request for the page, with more highlights than a request could name.
  for (let n = 1; n <= 22; n++) {
    await select(long.page, { from: `Paragraph ${String(n)} begins here.` });
    const each = await selectionIn(worker, long.tabId);
    await answered(worker, long.tabId, {
      kind: 'add-highlight',
      highlight: { id: uuidv7(), quote: each.quote, text: `Paragraph ${String(n)} begins here.` },
    });
  }
  const all = (await highlightsOf(opener, longId)).map((each) => each.id);
  check('the long article has 24 highlights', all.length === 24, String(all.length));
  page = await popup(context, long.tabId);
  await saved(page);
  await page.locator('[data-highlights]:not([hidden])').waitFor({ timeout: 5_000 });
  check(
    'the popup lists all 24, in a list that scrolls',
    (await page.locator('[data-highlight-count]').innerText()) === '24' &&
      (await page
        .locator('[data-highlight-list]')
        .evaluate((list) => list.scrollHeight > list.clientHeight)),
  );
  await page.locator('[data-highlight-list]').evaluate((list) => {
    list.scrollTo(0, list.scrollHeight);
  });
  await shoot(page, '09-popup-highlights');
  const paintedRanges = (count: number) =>
    until(
      async () => Object.values(await paints(long.page)).flat().length,
      (painted) => painted === count,
    );
  check('the page has all 24 painted', (await paintedRanges(24)) === 24);
  const height = (await page.locator('[data-popup]').boundingBox())?.height ?? 0;
  await page.click('[data-action="bin"]');
  await page.locator('[data-binned]:not([hidden])').waitFor();
  check(
    'Move to Bin says how many highlights went with the page, and the popup keeps its size',
    (await page.locator('[data-binned-words]').innerText()) ===
      'Moved to the bin, with 24 highlights.' &&
      Math.abs(((await page.locator('[data-popup]').boundingBox())?.height ?? 0) - height) < 1,
    await page.locator('[data-binned-words]').innerText(),
  );
  await shoot(page, '10-popup-binned-with-highlights');
  check(
    'the page and every highlight are in the Bin',
    (await statesOf(worker, [longId ?? '', ...all])).every((state) => state === 'trashed'),
  );
  check('and none stays painted', (await paintedRanges(0)) === 0);
  await page.click('[data-action="undo-bin"]');
  await saved(page);
  check('Undo paints them again without a reload', (await paintedRanges(24)) === 24);
  check(
    'Undo brings the page and every highlight back, but not the one deleted before',
    (await statesOf(worker, [longId ?? '', ...all])).every((state) => state === 'active') &&
      (await itemOf(worker, deleted)).state === 'trashed',
  );
  await page.click('[data-action="bin"]');
  await page.locator('[data-binned]:not([hidden])').waitFor();
  await page.close();
  page = await popup(context, long.tabId);
  await page.locator('[data-in-bin]:not([hidden])').waitFor();
  await page.click('[data-action="restore"]');
  await saved(page);
  check('Restore paints them again without a reload', (await paintedRanges(24)) === 24);
  check(
    'Restore from In the Bin brings the page and every highlight back, but not the one deleted before',
    (await statesOf(worker, [longId ?? '', ...all])).every((state) => state === 'active') &&
      (await itemOf(worker, deleted)).state === 'trashed',
  );
  await page.locator('[data-highlights]:not([hidden])').waitFor({ timeout: 5_000 });
  check(
    'and the popup lists them again',
    (await page.locator('[data-highlight-count]').innerText()) === '24',
  );
  await page.close();

  // A highlight Marfa refuses while its page saves.
  const refused = await tabOf(context, worker, '/refused');
  await select(refused.page, { from: 'Marfa refuses this.' });
  await refuseHighlights(worker, true);
  await command(worker, refused.tabId);
  const refusedWords = await pill(refused.page);
  check(
    '⌃⇧H when Marfa refuses the highlight says the page is saved, but not the highlight',
    refusedWords?.startsWith('The page is saved, but not the highlight') === true,
    refusedWords ?? 'no pill',
  );
  const refusedId = await savedId(opener, refused.tabId, '/refused');
  if (refusedId !== null) binned.push({ tabId: refused.tabId, path: '/refused', id: refusedId });
  check(
    'and the page is saved, with no highlight',
    refusedId !== null && (await highlightsOf(opener, refusedId)).length === 0,
  );

  const refusedPopup = await tabOf(context, worker, '/refused-popup');
  await select(refusedPopup.page, { from: 'Marfa refuses this at first.' });
  page = await popup(context, refusedPopup.tabId);
  await page.locator('[data-action="save"]:not([hidden]):not([disabled])').waitFor();
  await page.click('[data-action="save"]');
  await page.locator('[data-problem]:not([hidden])').waitFor({ timeout: 15_000 });
  check(
    'popup Save when Marfa refuses the highlight keeps the popup open on the saved page, and says so',
    (await page.locator('[data-problem-words]').innerText()) === 'The highlight wasn’t saved' &&
      (await page.locator('[data-action="problem"]').innerText()) === 'Try Again' &&
      (await page.locator('[data-action="save"]').isHidden()),
  );
  await shoot(page, 'popup-highlight-not-saved');
  const refusedPopupId = await savedId(opener, refusedPopup.tabId, '/refused-popup');
  if (refusedPopupId !== null) {
    binned.push({ tabId: refusedPopup.tabId, path: '/refused-popup', id: refusedPopupId });
  }
  await refuseHighlights(worker, false);
  await page.click('[data-action="problem"]');
  await page.locator('[data-highlights]:not([hidden])').waitFor({ timeout: 10_000 });
  found = await highlightsOf(opener, refusedPopupId);
  check(
    'Try Again saves the highlight and lists it',
    found.length === 1 &&
      found[0]?.anchor?.exact === 'Marfa refuses this at first.' &&
      (await page.locator('[data-action="bin"]').isVisible()),
    JSON.stringify(found),
  );
  await page.close();

  const settings = await openPage(context, 'settings.html');
  for (const { tabId, path, id } of binned) {
    await value(settings, { kind: 'bin', tabId, address: `${SITE}${path}`, id });
  }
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
