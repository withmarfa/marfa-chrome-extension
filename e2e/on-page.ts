// Highlights on the page, through the built extension, into a real Marfa, from Chromium: the highlighter
// registered with access to all sites and removed when access or the settings go, painting on load and after a
// reload, the bar and Saved, the card's color, note and Delete, the note mark, an overlapping highlight, a version
// conflict and an unreachable Marfa while the card is open, two tabs on one page, a page whose CSS fights back, a
// page darker or lighter than the system, a page that renders again, one that adds text late, one that navigates
// in place, and the settings reaching open tabs; then, without access to all sites, the highlighter run by the
// popup and by ⌃⇧H. Run `pnpm build`, then `pnpm test:e2e:on-page` with the same settings as `pnpm test:e2e`
// (e2e/README.md).
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BrowserContext, CDPSession, Page, Worker } from 'playwright';
import type { browser } from 'wxt/browser';
import type { Highlight } from '../lib/highlights.ts';
import {
  approve,
  check,
  clearPill,
  extensionCopy,
  grantedThenOptional,
  itemOf,
  launch,
  listen,
  MARFA,
  openPage,
  portOf,
  report,
  value,
  workerOf,
} from './browser.ts';

declare const chrome: typeof browser;

const SHOTS = process.env.MARFA_E2E_SCREENSHOTS ?? null;

const STORY = [
  'Ten years ago the overnight train looked finished. Operators cut the routes that lost money, and cheap flights took the rest. Now the map is filling in again. New sleepers run from Brussels to Prague, from Vienna to Amsterdam and from Stockholm to Hamburg, and most sell out in summer.',
  'The people who ride them are not who the operators expected. They are not rail fans or the very cautious. They are people who want to arrive rested, in the middle of a city, without losing a working day to an airport.',
  'The hard part is not the trains. It is the borders. Each country runs its own tracks, its own drivers and its own rules, and a sleeper that crosses three borders has to satisfy all of them.',
  'Operators that have made it work share their carriages between routes, so a car that runs north on Monday runs south on Tuesday. Rolling stock is the other limit: a sleeper carriage costs more than a seated one and earns money for only half the day.',
  'None of this makes the night train cheap. A bed in a shared compartment still costs more than most flights on the same route. But the price buys something a flight cannot: a night’s sleep, and a morning that starts in the center of town.',
];
const RESTED =
  'They are not rail fans or the very cautious. They are people who want to arrive rested, in the middle of a city, without losing a working day to an airport.';
const BORDERS = 'Each country runs its own tracks, its own drivers and its own rules,';
const BED = 'A bed in a shared compartment still costs more than most flights on the same route.';
const CHEAP = 'None of this makes the night train cheap. A bed in a shared compartment';
const STOCK = 'Rolling stock is the other limit';

function story(colors: string): string {
  return `<title>The night train comes back</title>
<style>body { margin: 0; ${colors} } article { font: 19px/1.6 Georgia, serif; max-width: 640px;
margin: 0 auto; padding: 48px 24px; } h1 { font-size: 32px; line-height: 1.2; margin: 0 0 28px; }
p { margin: 0 0 22px; }</style></head><body><article><h1>The night train comes back</h1>
${STORY.map((paragraph) => `<p>${paragraph}</p>`).join('\n')}</article>`;
}

let late = false;
const SPA = {
  '/spa/one': 'The first page of the app says the tide is out.',
  '/spa/two': 'The second page of the app says the tide is in.',
};

const PAGES: Record<string, () => string> = {
  '/article': () => story('background: #faf9f7; color: #1d1d1f;'),
  '/dark': () => story('background: #121214; color: #e8e8ea;'),
  '/unsaved': () => `<title>Never saved</title></head><body><p>Nobody saves this page.</p>`,
  '/hostile': () => `<title>A page that fights back</title>
<style>* { all: unset; } p, span, mark, div { display: block; background: red !important; color: lime !important;
font: 30px/1.2 monospace !important; } marfa-for-chrome { display: none !important; opacity: 0 !important; }
#cover:not(:popover-open) { display: none !important; }</style>
</head><body><p><span>Some words</span> in a <mark>marked</mark> paragraph that the owner highlights.</p>
<p>A second paragraph, which the bar highlights in green.</p>
<input id="field" value="Words in a field"><div id="editable" contenteditable="true">Words being written.</div>
<div id="cover" popover="manual" style="position: fixed !important; inset: 0 !important; width: 100vw !important;
height: 100vh !important; margin: 0 !important; background: rgba(255, 0, 0, 0.2) !important;
pointer-events: auto !important;"></div><script>
addEventListener('mouseup', () => { if (window.coverOnRelease) document.getElementById('cover').showPopover(); });
</script>`,
  '/react': () => `<title>Rendered again and again</title></head><body><div id="app"></div><script>
const words = ['The page draws itself again and again.', 'Each time, every node is new.'];
window.rerender = () => {
  const app = document.getElementById('app');
  app.replaceChildren(...words.map((text) => Object.assign(document.createElement('p'), { textContent: text })));
};
window.renders = 0;
rerender();
setInterval(() => { if (window.live && window.renders < 4) { window.renders++; rerender(); } }, 300);
</script>`,
  '/dynamic':
    () => `<title>Text that arrives late</title></head><body><p>The page starts with this.</p>
<div id="later">${late ? '' : '<p>And this sentence arrives late.</p>'}</div>${
      late
        ? `<script>setTimeout(() => { document.getElementById('later').innerHTML =
'<p>And this sentence arrives late.</p>'; }, 3000);</script>`
        : ''
    }`,
};

const root = await mkdtemp(join(tmpdir(), 'marfa-chrome-e2e-on-page-'));
const site = await listen((request, response) => {
  const path = new URL(request.url ?? '/', 'http://x').pathname;
  let body = PAGES[path]?.();
  if (path in SPA) {
    body = `<title>An app</title></head><body><nav><a id="one" href="/spa/one">One</a>
<a id="two" href="/spa/two">Two</a></nav><main></main><script>
const pages = ${JSON.stringify(SPA)};
const show = () => { document.querySelector('#loading')?.remove();
  document.querySelector('main').replaceChildren(
  Object.assign(document.createElement('p'), { textContent: pages[location.pathname] }));
  document.querySelector('link[rel=canonical]').href = location.href; };
document.head.append(Object.assign(document.createElement('link'), { rel: 'canonical' }));
for (const link of document.querySelectorAll('nav a')) {
  link.addEventListener('click', (event) => {
    event.preventDefault();
    history.pushState(null, '', link.getAttribute('href'));
    document.body.append(Object.assign(document.createElement('div'), { id: 'loading', textContent: 'Loading' }));
    setTimeout(show, 400);
  });
}
show();
</script>`;
  }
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

async function until<T>(read: () => Promise<T>, done: (value: T) => boolean, ms = 10_000) {
  const end = Date.now() + ms;
  let last = await read();
  while (!done(last) && Date.now() < end) {
    await new Promise((resolve) => setTimeout(resolve, 150));
    last = await read();
  }
  return last;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function tabOf(context: BrowserContext, worker: Worker, path: string) {
  const page = await context.newPage();
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(`${SITE}${path}`);
  const tabId = await worker.evaluate(async (address) => {
    const tabs = await chrome.tabs.query({ url: address });
    return Math.max(-1, ...tabs.map((each) => each.id ?? -1));
  }, `${SITE}${path}`);
  return { page, tabId, path };
}
type Tab = Awaited<ReturnType<typeof tabOf>>;

async function command(worker: Worker, tabId: number): Promise<void> {
  await worker.evaluate(async (tabId) => {
    const tab = await chrome.tabs.get(tabId);
    const event = chrome.commands.onCommand as unknown as {
      dispatch: (command: string, tab: unknown) => void;
    };
    event.dispatch('highlight-selection', tab);
  }, tabId);
}

/** The range of the `nth` place `words` stand in the body's text, as the page's own script would find it. */
const RANGE = `(words, nth) => {
  const nodes = [];
  let text = '';
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    nodes.push({ node, start: text.length });
    text += node.nodeValue ?? '';
  }
  let start = -1;
  for (let found = 0; found <= nth; found++) start = text.indexOf(words, start + 1);
  if (start === -1) throw new Error('The page has no “' + words + '”.');
  const end = start + words.length;
  const first = nodes.findLast((each) => each.start <= start);
  const last = nodes.findLast((each) => each.start < end);
  const range = document.createRange();
  range.setStart(first.node, start - first.start);
  range.setEnd(last.node, end - last.start);
  return range;
}`;

async function select(page: Page, words: string): Promise<void> {
  await page.evaluate(`(() => {
    const range = (${RANGE})(${JSON.stringify(words)}, 0);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  })()`);
}

/** Selects `words` by script, then as the owner does by keys: the end moved on a character and back. */
async function selectByKeys(page: Page, words: string): Promise<void> {
  await select(page, words);
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowLeft');
}

/** Selects as the owner does: a press, a drag and a release. */
async function drag(page: Page, words: string): Promise<void> {
  const rects = await rectsOf(page, words);
  const first = rects[0];
  const last = rects[rects.length - 1];
  if (first === undefined || last === undefined) throw new Error(`No “${words}” to drag over.`);
  await page.mouse.move(first.left + 1, first.top + first.height / 2);
  await page.mouse.down();
  await page.mouse.move(last.right - 1, last.top + last.height / 2, { steps: 8 });
  await page.mouse.up();
}

async function rectsOf(page: Page, words: string): Promise<DOMRect[]> {
  return page.evaluate<DOMRect[]>(`(() => {
    const range = (${RANGE})(${JSON.stringify(words)}, 0);
    return Array.from(range.getClientRects()).map((rect) => rect.toJSON());
  })()`);
}

/** Clicks the middle of the first line of `words`. */
async function clickWords(page: Page, words: string): Promise<void> {
  const [first] = await rectsOf(page, words);
  if (first === undefined) throw new Error(`No “${words}” to click.`);
  await page.mouse.click(first.left + Math.min(first.width / 2, 40), first.top + first.height / 2);
}

/** What the page's own script sees painted: each color the extension registered, with the text of each range. */
async function paints(page: Page): Promise<Record<string, string[]>> {
  return page.evaluate(() => {
    const found: Record<string, string[]> = {};
    CSS.highlights.forEach((highlight, name) => {
      if (!name.startsWith('marfa-for-chrome-')) return;
      const texts: string[] = [];
      highlight.forEach((range) => {
        texts.push((range as Range).toString());
      });
      found[name.slice('marfa-for-chrome-'.length)] = texts;
    });
    return found;
  });
}

const painted = (all: Record<string, string[]>, color: string, words: string) =>
  all[color]?.includes(words) === true;
const nothingPainted = (all: Record<string, string[]>) =>
  Object.values(all).every((texts) => texts.length === 0);

interface DomNode {
  nodeId: number;
  nodeType: number;
  localName: string;
  nodeValue: string;
  attributes?: string[];
  children?: DomNode[];
  shadowRoots?: DomNode[];
}

interface Part {
  node: number;
  tag: string;
  attrs: Record<string, string>;
  text: string;
  box: { x: number; y: number; width: number; height: number } | null;
}

/** Reads what the extension draws, through its closed shadow root, as DevTools can. */
async function withUi<T>(page: Page, use: (parts: Part[], cdp: CDPSession) => Promise<T>) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { root } = (await cdp.send('DOM.getDocument', { depth: -1, pierce: true })) as {
      root: DomNode;
    };
    const hosts: DomNode[] = [];
    const findHosts = (node: DomNode) => {
      if (node.localName === 'marfa-for-chrome') hosts.push(node);
      for (const child of node.children ?? []) findHosts(child);
    };
    findHosts(root);
    const textOf = (node: DomNode): string =>
      node.nodeType === 3
        ? node.nodeValue
        : node.localName === 'style'
          ? ''
          : [...(node.children ?? [])].map(textOf).join('');
    const parts: Part[] = [];
    const walk = async (node: DomNode) => {
      if (node.nodeType === 1 && node.localName !== 'style') {
        const attrs: Record<string, string> = {};
        const list = node.attributes ?? [];
        for (let at = 0; at + 1 < list.length; at += 2) attrs[list[at] ?? ''] = list[at + 1] ?? '';
        let box: Part['box'] = null;
        try {
          const { quads } = await cdp.send('DOM.getContentQuads', { nodeId: node.nodeId });
          const quad = quads[0];
          if (quad !== undefined) {
            const xs = [quad[0] ?? 0, quad[2] ?? 0, quad[4] ?? 0, quad[6] ?? 0];
            const ys = [quad[1] ?? 0, quad[3] ?? 0, quad[5] ?? 0, quad[7] ?? 0];
            box = {
              x: Math.min(...xs),
              y: Math.min(...ys),
              width: Math.max(...xs) - Math.min(...xs),
              height: Math.max(...ys) - Math.min(...ys),
            };
          }
        } catch {
          // Not rendered.
        }
        parts.push({
          node: node.nodeId,
          tag: node.localName,
          attrs,
          text: textOf(node).trim(),
          box,
        });
      }
      for (const child of [...(node.children ?? []), ...(node.shadowRoots ?? [])]) {
        await walk(child);
      }
    };
    for (const host of hosts) for (const shadow of host.shadowRoots ?? []) await walk(shadow);
    return await use(parts, cdp);
  } finally {
    await cdp.detach();
  }
}

const partsOf = (page: Page) => withUi(page, (parts) => Promise.resolve(parts));
type Match = (part: Part) => boolean;
const classed =
  (name: string): Match =>
  (part) =>
    part.attrs.class?.split(' ').includes(name) === true;
const labelled =
  (label: string): Match =>
  (part) =>
    part.attrs['aria-label'] === label;
const BAR: Match = (part) => classed('bar')(part) && part.attrs['data-state'] === 'choose';
const SAVED: Match = (part) => classed('bar')(part) && part.text === 'Saved';
const CARD: Match = (part) => part.attrs.role === 'dialog';
const NOTE: Match = (part) => part.tag === 'textarea';
const MARK: Match = labelled('Show Note');
const SAY: Match = (part) => part.attrs.role === 'status' && classed('say')(part);
const inCard =
  (label: string): Match =>
  (part) =>
    part.attrs.role === 'radio' && part.attrs['aria-label'] === label;
const inBar =
  (label: string): Match =>
  (part) =>
    part.attrs['aria-label'] === label && part.attrs.role !== 'radio';

async function partOf(page: Page, match: Match): Promise<Part | null> {
  return (await partsOf(page)).find(match) ?? null;
}

async function waitPart(page: Page, match: Match, ms = 10_000): Promise<Part | null> {
  return until(
    () => partOf(page, match),
    (part) => part?.box != null,
    ms,
  );
}

/** Whether the part is gone or hidden within `ms`. */
async function gone(page: Page, match: Match, ms = 5_000): Promise<boolean> {
  const part = await until(
    () => partOf(page, match),
    (part) => part?.box == null,
    ms,
  );
  return part?.box == null;
}

/** Clicks the part once it has stopped moving, as it does on the frame after it is drawn. */
async function press(page: Page, match: Match): Promise<boolean> {
  let part = await waitPart(page, match);
  for (let tries = 0; part?.box != null && tries < 10; tries++) {
    await pause(50);
    const again = await partOf(page, match);
    if (JSON.stringify(again?.box) === JSON.stringify(part.box)) break;
    part = again;
  }
  if (part?.box == null) return false;
  await page.mouse.click(part.box.x + part.box.width / 2, part.box.y + part.box.height / 2);
  return true;
}

/** Runs `fn` on a part of the extension's own, as `this`, and answers what it returns. */
async function onPart<T>(page: Page, match: Match, fn: string): Promise<T | null> {
  return withUi(page, async (parts, cdp) => {
    const part = parts.find(match);
    if (part === undefined) return null;
    const { object } = (await cdp.send('DOM.resolveNode', { nodeId: part.node })) as {
      object: { objectId: string };
    };
    const { result } = (await cdp.send('Runtime.callFunctionOn', {
      objectId: object.objectId,
      functionDeclaration: fn,
      returnByValue: true,
    })) as { result: { value: T } };
    return result.value;
  });
}

const background = (page: Page, match: Match) =>
  onPart<string>(page, match, 'function () { return getComputedStyle(this).backgroundColor; }');
const noteValue = (page: Page) => onPart<string>(page, NOTE, 'function () { return this.value; }');
const noteFocused = (page: Page) =>
  onPart<boolean>(page, NOTE, 'function () { return this.getRootNode().activeElement === this; }');
const checked = async (page: Page) =>
  (await partsOf(page)).find(
    (part) => inCard(part.attrs['aria-label'] ?? '')(part) && part.attrs['aria-checked'] === 'true',
  )?.attrs['aria-label'] ?? null;

/** Whether the highlighter runs in the tab: its mark is in the extension's isolated world. */
async function running(worker: Worker, tabId: number): Promise<boolean> {
  return worker.evaluate(async (tabId) => {
    const [ran] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => Symbol.for('marfa-for-chrome.highlighter') in globalThis,
    });
    return ran?.result === true;
  }, tabId);
}

interface Registered {
  id: string;
  js?: string[];
  matches?: string[];
  runAt?: string;
  allFrames?: boolean;
}

async function registered(worker: Worker): Promise<Registered[]> {
  return worker.evaluate(() => chrome.scripting.getRegisteredContentScripts());
}

async function setHighlights(worker: Worker, change: Record<string, unknown>): Promise<void> {
  await worker.evaluate(async (change) => {
    const { highlights } = await chrome.storage.sync.get<{ highlights?: object }>('highlights');
    await chrome.storage.sync.set({ highlights: { ...highlights, ...change } });
  }, change);
}

/** Cuts the worker off from Marfa: for writes alone, or for everything. */
async function cutOff(worker: Worker, mode: 'none' | 'writes' | 'all'): Promise<void> {
  await worker.evaluate(
    ({ marfa, mode }) => {
      const scope = globalThis as unknown as { cut?: string };
      if (scope.cut === undefined) {
        const original = globalThis.fetch;
        globalThis.fetch = async (input, init) => {
          const request = input instanceof Request ? input : new Request(input, init);
          const cut = scope.cut === 'all' || (scope.cut === 'writes' && request.method !== 'GET');
          if (cut && request.url.startsWith(marfa)) throw new TypeError('Failed to fetch');
          return original(input, init);
        };
      }
      scope.cut = mode;
    },
    { marfa: MARFA, mode },
  );
}

async function savedId(opener: Page, tabId: number, address: string): Promise<string | null> {
  const found = await value(opener, { kind: 'lookup', tabId, page: { address, canonical: null } });
  return found.state === 'saved' ? found.page.id : null;
}

async function highlightsOf(opener: Page, pageId: string | null): Promise<Highlight[]> {
  return pageId === null ? [] : value(opener, { kind: 'highlights', pageId });
}

async function connect(context: BrowserContext): Promise<void> {
  const page = await openPage(context, 'connect.html');
  await page.locator('#connect:not([hidden])').waitFor();
  await page.fill('#address', new URL(MARFA).host);
  await approve(context, () => page.click('#connect button[type=submit]'), { mayPass: true });
  await page.locator('#connected:not([hidden])').waitFor({ timeout: 20_000 });
  await page.close();
}

async function disconnect(context: BrowserContext, bin: { tab: Tab; id: string }[]) {
  const settings = await openPage(context, 'settings.html');
  for (const { tab, id } of bin) {
    await value(settings, { kind: 'bin', tabId: tab.tabId, address: `${SITE}${tab.path}`, id });
  }
  await settings.click('[data-action="disconnect"]');
  await settings.locator('[data-note]:not(:empty)').waitFor();
  const note = await settings.locator('[data-note]').innerText();
  check('Disconnect revokes the app at Marfa', note.startsWith('Disconnected. Your Marfa'), note);
  await settings.close();
}

async function shoot(page: Page, name: string): Promise<void> {
  if (SHOTS !== null) await page.screenshot({ path: join(SHOTS, `${name}.png`) });
}

/** Saves the page with a highlight of `words`, as ⌃⇧H does, and answers the page's ID once it is painted. */
async function saveWith(opener: Page, worker: Worker, tab: Tab, words: string) {
  await select(tab.page, words);
  await command(worker, tab.tabId);
  const all = await until(
    () => paints(tab.page),
    (found) => Object.values(found).some((texts) => texts.includes(words)),
  );
  await clearPill(tab.page);
  const id = await savedId(opener, tab.tabId, `${SITE}${tab.path}`);
  return { id, painted: Object.values(all).some((texts) => texts.includes(words)) };
}

const binned: { tab: Tab; id: string }[] = [];

try {
  if (SHOTS !== null) await mkdir(SHOTS, { recursive: true });
  context = await grantedThenOptional(join(root, 'all'), [`${MARFA}/*`, '<all_urls>']);
  let worker = await workerOf(context);
  await connect(context);
  check('connects to Marfa', true);
  const opener = await openPage(context, 'settings.html');

  const scripts = await until(
    () => registered(worker),
    (found) => found.length > 0,
  );
  const script = scripts[0];
  check(
    'with access to all sites, the worker registers the highlighter for the top frame of web pages',
    scripts.length === 1 &&
      script?.id === 'highlighter' &&
      script.js?.[0] === 'page-highlighter.js' &&
      JSON.stringify(script.matches) === '["*://*/*"]' &&
      script.runAt === 'document_idle' &&
      script.allFrames === false,
    JSON.stringify(scripts),
  );

  // A page that isn't saved: the highlighter runs, and offers nothing.
  const unsaved = await tabOf(context, worker, '/unsaved');
  check(
    'the highlighter runs on a page as it loads',
    await until(
      () => running(worker, unsaved.tabId),
      (yes) => yes,
    ),
  );
  await selectByKeys(unsaved.page, 'Nobody saves this page.');
  await pause(800);
  check('no bar on a page that isn’t saved', (await partOf(unsaved.page, BAR)) === null);
  check(
    'and no paint rules on a page with nothing painted',
    (await unsaved.page.evaluate(() => document.adoptedStyleSheets.length)) === 0,
  );

  // ⌃⇧H saves the article and paints its highlight.
  const article = await tabOf(context, worker, '/article');
  const first = await saveWith(opener, worker, article, RESTED);
  if (first.id !== null) binned.push({ tab: article, id: first.id });
  check('⌃⇧H on a page not saved yet saves it and paints the highlight', first.painted);
  check(
    'in the default color, yellow',
    painted(await paints(article.page), 'yellow', RESTED),
    JSON.stringify(await paints(article.page)),
  );

  // The bar: frame 14, then Saved: frame 16.
  await selectByKeys(article.page, BORDERS);
  const bar = await waitPart(article.page, BAR);
  const [bordersLine] = await rectsOf(article.page, BORDERS);
  const barParts = await partsOf(article.page);
  check(
    'selecting text on a saved page shows the bar above it, with six colors and Add Note',
    bar?.box != null &&
      bordersLine !== undefined &&
      bar.box.y + bar.box.height <= bordersLine.top &&
      Math.round(bar.box.height) === 36 &&
      ['Yellow', 'Blue', 'Green', 'Pink', 'Orange', 'Purple', 'Add Note'].every((label) =>
        barParts.some(inBar(label)),
      ),
    JSON.stringify(bar?.box),
  );
  await shoot(article.page, '14-highlight-bar-light');
  await press(article.page, inBar('Blue'));
  const saved = await waitPart(article.page, SAVED);
  check('a color saves the highlight and the bar says Saved', saved !== null);
  await shoot(article.page, '16-highlight-saved-light');
  check(
    'the new highlight is painted blue, and the selection is gone',
    painted(await paints(article.page), 'blue', BORDERS) &&
      (await article.page.evaluate(() => getSelection()?.isCollapsed)) === true,
    JSON.stringify({
      paints: await paints(article.page),
      selection: await article.page.evaluate(() => getSelection()?.toString()),
    }),
  );
  check('Saved fades on its own', await gone(article.page, SAVED, 4_000));
  let found = await highlightsOf(opener, first.id);
  const borders = found.find((each) => each.anchor?.exact === BORDERS);
  check(
    'and Marfa holds it, blue, as a highlight of the page',
    borders?.color === 'blue' && borders.text === BORDERS,
    JSON.stringify(found),
  );

  check(
    'the paint rules and the highlight registry name only colors',
    await article.page.evaluate(
      () =>
        document.adoptedStyleSheets.some((sheet) =>
          Array.from(sheet.cssRules).some((rule) =>
            rule.cssText.startsWith('::highlight(marfa-for-chrome-'),
          ),
        ) &&
        [...CSS.highlights.keys()].every((name) =>
          /^marfa-for-chrome-(yellow|blue|green|pink|orange|purple)$/.test(name),
        ),
    ),
    JSON.stringify(await article.page.evaluate(() => [...CSS.highlights.keys()])),
  );

  // A selection the page's script makes gets no bar, even at the owner's next key.
  await select(article.page, STOCK);
  await article.page.keyboard.press('Shift');
  await pause(800);
  check('no bar for a selection the page made', (await partOf(article.page, BAR)) === null);
  await article.page.evaluate(() => getSelection()?.removeAllRanges());

  // Escape and a collapsed selection hide the bar.
  await selectByKeys(article.page, STOCK);
  await waitPart(article.page, BAR);
  await article.page.keyboard.press('Escape');
  check('Escape hides the bar', await gone(article.page, BAR));
  await selectByKeys(article.page, STOCK);
  await waitPart(article.page, BAR);
  await article.page.evaluate(() => getSelection()?.removeAllRanges());
  check('a selection that goes hides the bar', await gone(article.page, BAR));

  // A drag, then Add Note: the default color, the card open with its note focused.
  await setHighlights(worker, { defaultColor: 'green' });
  await drag(article.page, BED);
  const dragged = await article.page.evaluate(() => getSelection()?.toString() ?? '');
  check('a drag selects the words and shows the bar', (await waitPart(article.page, BAR)) !== null);
  await press(article.page, inBar('Add Note'));
  const card = await waitPart(article.page, CARD);
  check(
    'Add Note saves the highlight in the default color and opens its card with the note focused',
    card !== null &&
      (await checked(article.page)) === 'Green' &&
      (await noteFocused(article.page)) === true &&
      painted(await paints(article.page), 'green', dragged),
    JSON.stringify(await paints(article.page)),
  );
  await article.page.keyboard.type('Check the March fares.');
  found = await until(
    () => highlightsOf(opener, first.id),
    (all) => all.some((each) => each.note === 'Check the March fares.'),
  );
  const bed = found.find((each) => each.anchor?.exact === dragged);
  check(
    'the note saves after a pause in typing',
    bed?.note === 'Check the March fares.' && bed.color === 'green',
    JSON.stringify(bed),
  );
  await article.page.keyboard.press('Escape');
  check('Escape closes the card', await gone(article.page, CARD));
  await setHighlights(worker, { defaultColor: 'yellow' });
  const mark = await waitPart(article.page, MARK);
  const bedRects = await rectsOf(article.page, dragged);
  const bedEnd = bedRects[bedRects.length - 1];
  check(
    'a highlight with a note shows a note mark at its end',
    mark?.box != null &&
      bedEnd !== undefined &&
      Math.abs(mark.box.x - bedEnd.right) < 8 &&
      mark.box.y >= bedEnd.top - 4 &&
      mark.box.y <= bedEnd.bottom,
    JSON.stringify({ mark: mark?.box, end: bedEnd }),
  );
  await press(article.page, MARK);
  check(
    'clicking the note mark opens the card with the note',
    (await waitPart(article.page, CARD)) !== null &&
      (await noteValue(article.page)) === 'Check the March fares.',
  );
  await article.page.mouse.click(40, 600);
  check('a click elsewhere closes the card', await gone(article.page, CARD));

  // The card on a click: frame 17, a color, a note saved on close.
  await clickWords(article.page, RESTED);
  await waitPart(article.page, CARD);
  check(
    'clicking a highlight opens its card with its color',
    (await checked(article.page)) === 'Yellow',
  );
  await press(article.page, NOTE);
  await article.page.keyboard.type('The case for the Berlin trip.');
  await shoot(article.page, '17-highlight-open-light');
  await article.page.mouse.click(40, 600);
  await gone(article.page, CARD);
  found = await until(
    () => highlightsOf(opener, first.id),
    (all) => all.some((each) => each.note === 'The case for the Berlin trip.'),
  );
  check(
    'a note typed just before the card closes is saved on close',
    found.some(
      (each) => each.anchor?.exact === RESTED && each.note === 'The case for the Berlin trip.',
    ),
  );
  await clickWords(article.page, RESTED);
  await waitPart(article.page, CARD);
  await press(article.page, inCard('Pink'));
  check(
    'a color in the card applies at once',
    painted(await paints(article.page), 'pink', RESTED) && (await checked(article.page)) === 'Pink',
  );
  found = await until(
    () => highlightsOf(opener, first.id),
    (all) => all.some((each) => each.anchor?.exact === RESTED && each.color === 'pink'),
  );
  check(
    'and reaches Marfa',
    found.some((each) => each.anchor?.exact === RESTED && each.color === 'pink'),
  );
  await article.page.keyboard.press('Escape');

  // A selection over an existing highlight.
  await selectByKeys(article.page, CHEAP);
  await waitPart(article.page, BAR);
  await press(article.page, inBar('Purple'));
  await waitPart(article.page, SAVED);
  check(
    'a selection that overlaps a highlight makes a second one, both painted',
    painted(await paints(article.page), 'purple', CHEAP) &&
      painted(await paints(article.page), 'green', dragged),
    JSON.stringify(await paints(article.page)),
  );
  await gone(article.page, SAVED, 4_000);
  await clickWords(article.page, 'A bed in a shared');
  await waitPart(article.page, CARD);
  check('a click where they overlap opens the newest', (await checked(article.page)) === 'Purple');
  await press(article.page, labelled('Delete Highlight'));
  check('Delete closes the card', await gone(article.page, CARD));
  const afterDelete = await paints(article.page);
  check(
    'and takes the highlight off the page, leaving the one under it',
    !painted(afterDelete, 'purple', CHEAP) && painted(afterDelete, 'green', dragged),
    JSON.stringify(afterDelete),
  );
  found = await highlightsOf(opener, first.id);
  check('and Marfa no longer lists it', !found.some((each) => each.anchor?.exact === CHEAP));

  // Painted again after a reload, and once only when injected again.
  await article.page.reload();
  const reloaded = await until(
    () => paints(article.page),
    (all) => painted(all, 'pink', RESTED) && painted(all, 'blue', BORDERS),
  );
  check(
    'after a reload, the page’s highlights are painted again',
    painted(reloaded, 'pink', RESTED) &&
      painted(reloaded, 'blue', BORDERS) &&
      painted(reloaded, 'green', dragged),
    JSON.stringify(reloaded),
  );
  check('with the note mark', (await waitPart(article.page, MARK)) !== null);
  await worker.evaluate(async (tabId) => {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['/page-highlighter.js'] });
  }, article.tabId);
  await pause(1_000);
  const twice = await paints(article.page);
  check(
    'running the highlighter again paints nothing twice',
    JSON.stringify(twice) === JSON.stringify(reloaded) &&
      (await article.page.evaluate(
        () => document.documentElement.querySelectorAll(':scope > marfa-for-chrome').length,
      )) === 1,
    JSON.stringify(twice),
  );

  // A version conflict while the card is open.
  const rested = found.find((each) => each.anchor?.exact === RESTED);
  await clickWords(article.page, RESTED);
  await waitPart(article.page, CARD);
  await worker.evaluate(
    async ({ tabId, id }) => {
      await chrome.scripting.executeScript({
        target: { tabId },
        func: (id: string) =>
          chrome.runtime.sendMessage({
            kind: 'change-highlight',
            id,
            change: { field: 'note', note: 'Changed on another computer.' },
          }),
        args: [id],
      });
    },
    { tabId: article.tabId, id: rested?.id ?? '' },
  );
  await press(article.page, inCard('Orange'));
  const said = await until(
    () => partOf(article.page, SAY),
    (part) => part?.text === 'Updated with a change made elsewhere.',
  );
  check(
    'a change made elsewhere while the card is open: the color still saves, and the card says so',
    said?.text === 'Updated with a change made elsewhere.' &&
      (await noteValue(article.page)) === 'Changed on another computer.' &&
      painted(await paints(article.page), 'orange', RESTED),
    said?.text,
  );
  found = await highlightsOf(opener, first.id);
  check(
    'and Marfa keeps both changes',
    found.some(
      (each) =>
        each.anchor?.exact === RESTED &&
        each.color === 'orange' &&
        each.note === 'Changed on another computer.',
    ),
  );

  // Marfa unreachable while the card saves.
  await cutOff(worker, 'writes');
  await press(article.page, NOTE);
  await article.page.keyboard.press('ControlOrMeta+A');
  await article.page.keyboard.type('Written while offline.');
  const offline = await until(
    () => partOf(article.page, SAY),
    (part) => part?.text.startsWith('Can’t connect to your Marfa.') === true,
  );
  check(
    'an unreachable Marfa while the card saves: the card says so quietly, with Try Again',
    offline?.text === 'Can’t connect to your Marfa.Try Again',
    offline?.text,
  );
  await shoot(article.page, 'card-unreachable-light');
  await cutOff(worker, 'none');
  await press(article.page, (part) => part.tag === 'button' && part.text === 'Try Again');
  check(
    'Try Again saves it',
    await gone(article.page, SAY),
    (await partOf(article.page, SAY))?.text,
  );
  found = await highlightsOf(opener, first.id);
  check(
    'and Marfa holds the note',
    found.some((each) => each.anchor?.exact === RESTED && each.note === 'Written while offline.'),
  );
  await article.page.keyboard.press('Escape');

  // Delete from the card.
  await clickWords(article.page, BORDERS);
  await waitPart(article.page, CARD);
  await press(article.page, labelled('Delete Highlight'));
  await gone(article.page, CARD);
  check(
    'Delete takes the highlight off the page',
    !painted(await paints(article.page), 'blue', BORDERS),
  );
  const bordersItem = borders === undefined ? null : await itemOf(worker, borders.id);
  check('and moves it to the Bin', bordersItem?.state === 'trashed', bordersItem?.state);

  // Two tabs on one page.
  const other = await tabOf(context, worker, '/article');
  await until(
    () => paints(other.page),
    (all) => painted(all, 'orange', RESTED),
  );
  await article.page.bringToFront();
  await selectByKeys(article.page, STOCK);
  await press(article.page, inBar('Orange'));
  await waitPart(article.page, SAVED);
  check(
    'a highlight made in one tab is painted in the other tab on the same page',
    painted(
      await until(
        () => paints(other.page),
        (all) => painted(all, 'orange', STOCK),
      ),
      'orange',
      STOCK,
    ),
    JSON.stringify(await paints(other.page)),
  );
  await other.page.bringToFront();
  await clickWords(other.page, STOCK);
  await waitPart(other.page, CARD);
  await article.page.bringToFront();
  await gone(article.page, SAVED, 4_000);
  await clickWords(article.page, STOCK);
  await waitPart(article.page, CARD);
  await press(article.page, labelled('Delete Highlight'));
  check(
    'deleted in one tab, it leaves the other tab, and the card open there closes',
    (await gone(other.page, CARD)) && !painted(await paints(other.page), 'orange', STOCK),
  );
  await other.page.close();

  // The system dark, the page light.
  await article.page.emulateMedia({ colorScheme: 'dark' });
  await clickWords(article.page, RESTED);
  await waitPart(article.page, CARD);
  check(
    'with the system dark on a light page, the card is dark',
    (await background(article.page, CARD)) === 'rgb(45, 46, 51)',
    (await background(article.page, CARD)) ?? '',
  );
  await shoot(article.page, 'card-system-dark-page-light');
  await article.page.keyboard.press('Escape');
  await article.page.emulateMedia({ colorScheme: 'light' });

  // The page dark, the system light; then both dark: frame 19.
  const dark = await tabOf(context, worker, '/dark');
  const darkSaved = await saveWith(opener, worker, dark, BED);
  if (darkSaved.id !== null) binned.push({ tab: dark, id: darkSaved.id });
  await clickWords(dark.page, BED);
  await waitPart(dark.page, CARD);
  check(
    'with the page dark and the system light, the card is light',
    (await background(dark.page, CARD)) === 'rgb(255, 255, 255)',
    (await background(dark.page, CARD)) ?? '',
  );
  await shoot(dark.page, 'card-system-light-page-dark');
  await dark.page.keyboard.press('Escape');
  await dark.page.emulateMedia({ colorScheme: 'dark' });
  await selectByKeys(dark.page, BORDERS);
  await waitPart(dark.page, BAR);
  check(
    'with both dark, the bar is dark',
    (await background(dark.page, BAR)) === 'rgb(45, 46, 51)',
    (await background(dark.page, BAR)) ?? '',
  );
  await shoot(dark.page, '19-on-page-dark-bar');
  await press(dark.page, inBar('Yellow'));
  await waitPart(dark.page, SAVED);
  await shoot(dark.page, '19-on-page-dark-saved');
  await gone(dark.page, SAVED, 4_000);
  await clickWords(dark.page, BED);
  await waitPart(dark.page, CARD);
  await press(dark.page, inCard('Blue'));
  await press(dark.page, NOTE);
  await dark.page.keyboard.type('Check the March fares.');
  await shoot(dark.page, '19-on-page-dark-card');
  await dark.page.keyboard.press('Escape');
  await dark.page.close();

  // A page whose CSS styles everything, hides our element and forces its colors.
  const hostile = await tabOf(context, worker, '/hostile');
  const hostileSaved = await saveWith(opener, worker, hostile, 'Some words in a marked paragraph');
  if (hostileSaved.id !== null) binned.push({ tab: hostile, id: hostileSaved.id });
  check('a page whose CSS fights back still gets its highlight painted', hostileSaved.painted);
  await hostile.page.evaluate(() => {
    (window as unknown as { coverOnRelease: boolean }).coverOnRelease = true;
  });
  await drag(hostile.page, 'A second paragraph');
  const hostileBar = await waitPart(hostile.page, BAR);
  check(
    'the bar is in the top layer',
    await hostile.page.evaluate(
      () => document.querySelector('marfa-for-chrome')?.matches(':popover-open') === true,
    ),
  );
  check(
    'and the bar keeps its own look',
    hostileBar?.box != null &&
      Math.round(hostileBar.box.height) === 36 &&
      (await background(hostile.page, BAR)) === 'rgb(255, 255, 255)',
    JSON.stringify(hostileBar?.box),
  );
  await press(hostile.page, inBar('Green'));
  check(
    'and saves, pressed above a popover the page showed in the top layer',
    (await waitPart(hostile.page, SAVED)) !== null,
  );
  await hostile.page.evaluate(() => {
    (window as unknown as { coverOnRelease: boolean }).coverOnRelease = false;
    document.querySelector<HTMLElement>('#cover')?.hidePopover();
  });
  await shoot(hostile.page, 'hostile-page');
  await gone(hostile.page, SAVED, 4_000);
  await clickWords(hostile.page, 'A second paragraph');
  check('and the card opens', (await waitPart(hostile.page, CARD)) !== null);
  await hostile.page.keyboard.press('Escape');
  await hostile.page.focus('#field');
  await hostile.page.evaluate(() => {
    document.querySelector<HTMLInputElement>('#field')?.select();
  });
  await hostile.page.keyboard.press('Shift');
  await pause(600);
  check('no bar for words in a field', (await partOf(hostile.page, BAR)) === null);
  await hostile.page.click('#editable');
  await drag(hostile.page, 'Words being written.');
  await pause(600);
  check('no bar for text being edited', (await partOf(hostile.page, BAR)) === null);
  await hostile.page.close();

  // A page that renders again and again.
  const react = await tabOf(context, worker, '/react');
  const reactSaved = await saveWith(opener, worker, react, 'Each time, every node is new.');
  if (reactSaved.id !== null) binned.push({ tab: react, id: reactSaved.id });
  await react.page.evaluate(() => {
    (window as unknown as { live: boolean }).live = true;
  });
  await pause(3_000);
  const kept = await react.page.evaluate(() => {
    const ranges: AbstractRange[] = [];
    CSS.highlights.get('marfa-for-chrome-yellow')?.forEach((range) => ranges.push(range));
    return {
      renders: (window as unknown as { renders: number }).renders,
      connected: ranges.length === 1 && ranges.every((range) => range.startContainer.isConnected),
      text: ranges.map((range) => (range as Range).toString()),
    };
  });
  check(
    'a page that renders its text again keeps its highlight painted on the new text',
    kept.renders === 4 && kept.connected && kept.text[0] === 'Each time, every node is new.',
    JSON.stringify(kept),
  );
  await react.page.evaluate(() => {
    (window as unknown as { live: boolean }).live = false;
  });
  await react.page.close();

  // A page that adds the highlighted text after it loads.
  const dynamic = await tabOf(context, worker, '/dynamic');
  const dynamicSaved = await saveWith(opener, worker, dynamic, 'And this sentence arrives late.');
  if (dynamicSaved.id !== null) binned.push({ tab: dynamic, id: dynamicSaved.id });
  late = true;
  await dynamic.page.reload();
  await pause(1_000);
  const before = await dynamic.page.evaluate(() => {
    const texts: string[] = [];
    CSS.highlights.get('marfa-for-chrome-yellow')?.forEach((range) => {
      texts.push(`${(range as Range).toString()} in ${String(range.startContainer.isConnected)}`);
    });
    return { texts, later: document.getElementById('later')?.textContent, at: performance.now() };
  });
  const after = await until(
    () => paints(dynamic.page),
    (all) => painted(all, 'yellow', 'And this sentence arrives late.'),
  );
  check(
    'a highlight whose text arrives after the page loads is painted once it arrives',
    before.texts.length === 0 && painted(after, 'yellow', 'And this sentence arrives late.'),
    JSON.stringify({ before, after }),
  );
  await dynamic.page.close();

  // A page that navigates in place.
  const two = await tabOf(context, worker, '/spa/two');
  const twoSaved = await saveWith(opener, worker, two, SPA['/spa/two']);
  if (twoSaved.id !== null) binned.push({ tab: two, id: twoSaved.id });
  await two.page.close();
  const one = await tabOf(context, worker, '/spa/one');
  const oneSaved = await saveWith(opener, worker, one, SPA['/spa/one']);
  if (oneSaved.id !== null) binned.push({ tab: one, id: oneSaved.id });
  await one.page.click('#two');
  const moved = await until(
    () => paints(one.page),
    (all) => painted(all, 'yellow', SPA['/spa/two']),
  );
  check(
    'a page that navigates in place clears the old page’s highlights and paints the new page’s',
    painted(moved, 'yellow', SPA['/spa/two']) && !painted(moved, 'yellow', SPA['/spa/one']),
    JSON.stringify(moved),
  );
  await one.page.close();

  // The settings reach the open tab.
  await article.page.bringToFront();
  await setHighlights(worker, { showOnPages: false });
  check(
    'turning off Show highlights on pages takes the paint off at once',
    nothingPainted(await until(() => paints(article.page), nothingPainted)) &&
      (await gone(article.page, MARK)),
  );
  await selectByKeys(article.page, STOCK);
  await press(article.page, inBar('Add Note'));
  check(
    'with highlights not shown, Add Note still opens the card',
    (await waitPart(article.page, CARD)) !== null,
  );
  await press(article.page, labelled('Delete Highlight'));
  await gone(article.page, CARD);
  await setHighlights(worker, { showOnPages: true });
  check(
    'and turning it on paints them again',
    painted(
      await until(
        () => paints(article.page),
        (all) => painted(all, 'orange', RESTED),
      ),
      'orange',
      RESTED,
    ),
  );
  await setHighlights(worker, { showBarOnSelection: false });
  await pause(300);
  await selectByKeys(article.page, STOCK);
  await pause(800);
  check('no bar when Show the bar is off', (await partOf(article.page, BAR)) === null);
  await setHighlights(worker, { showOnPages: false });
  check(
    'with both switches off, the worker removes the highlighter',
    (
      await until(
        () => registered(worker),
        (all) => all.length === 0,
      )
    ).length === 0,
  );
  await setHighlights(worker, { showOnPages: true, showBarOnSelection: true });
  check(
    'and registers it again when one is on',
    (
      await until(
        () => registered(worker),
        (all) => all.length === 1,
      )
    ).length === 1,
  );

  // An unreachable Marfa as the page loads: nothing shows.
  await cutOff(worker, 'all');
  await article.page.reload();
  await pause(2_000);
  check(
    'with Marfa unreachable, a page loads with nothing drawn on it',
    nothingPainted(await paints(article.page)) && (await partsOf(article.page)).length === 0,
  );
  await cutOff(worker, 'none');
  await article.page.close();

  await disconnect(
    context,
    binned.splice(0).filter((each) => each.tab !== article),
  );
  check(
    'access to all sites turned off: the worker removes the highlighter',
    await worker.evaluate(async () => {
      await chrome.permissions.remove({ origins: ['<all_urls>'] });
      for (let tries = 0; tries < 50; tries++) {
        if ((await chrome.scripting.getRegisteredContentScripts()).length === 0) return true;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      return false;
    }),
  );
  await context.close();
  const extension = join(root, 'all', 'extension');
  const manifestPath = join(extension, 'manifest.json');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8')) as Record<string, unknown>;
  manifest.host_permissions = ['<all_urls>'];
  await writeFile(manifestPath, JSON.stringify(manifest));
  context = await launch(join(root, 'all', 'profile'), extension);
  worker = await workerOf(context);
  check(
    'and access back on: the worker registers it again',
    (
      await until(
        () => registered(worker),
        (all) => all.length === 1,
      )
    ).length === 1,
  );
  await context.close();

  // Without access to all sites: the popup and ⌃⇧H run the highlighter.
  const narrow = await extensionCopy(join(root, 'narrow', 'extension'), [
    `${MARFA}/*`,
    'http://127.0.0.1/*',
  ]);
  context = await launch(join(root, 'narrow', 'profile'), narrow);
  worker = await workerOf(context);
  await connect(context);
  const narrowOpener = await openPage(context, 'settings.html');
  check(
    'without access to all sites, nothing is registered',
    (await registered(worker)).length === 0,
  );
  const again = await tabOf(context, worker, '/article');
  await pause(1_500);
  check(
    'and a saved page loads with nothing painted',
    nothingPainted(await paints(again.page)) && !(await running(worker, again.tabId)),
  );
  const againId = await savedId(narrowOpener, again.tabId, `${SITE}/article`);
  if (againId !== null) binned.push({ tab: again, id: againId });
  check(
    'until the toolbar button looks the page up, which runs the highlighter and paints',
    painted(
      await until(
        () => paints(again.page),
        (all) => painted(all, 'orange', RESTED),
      ),
      'orange',
      RESTED,
    ),
  );
  const fresh = await tabOf(context, worker, '/unsaved');
  const freshSaved = await saveWith(narrowOpener, worker, fresh, 'Nobody saves this page.');
  if (freshSaved.id !== null) binned.push({ tab: fresh, id: freshSaved.id });
  check(
    '⌃⇧H on a page not saved runs the highlighter and paints the new highlight',
    freshSaved.painted,
  );
  await selectByKeys(fresh.page, 'saves this');
  check('and the bar then works on that page', (await waitPart(fresh.page, BAR)) !== null);
  await disconnect(context, binned.splice(0));
} finally {
  await context?.close();
  site.close();
  await rm(root, { recursive: true, force: true });
}

report();
