// Highlights on the page, through the built extension, into a real Marfa, from Chromium: the highlighter
// registered with access to all sites and removed when access or the settings go, painting on load and after a
// reload, the bar and Saved, the card's color, note and Delete, the note mark, an overlapping highlight, a version
// conflict and an unreachable Marfa while the card is open, two tabs on one page, a page whose CSS fights back, a
// page darker or lighter than the system, a page that renders again, one that adds text late, one that navigates
// in place as its card changes, and the settings reaching open tabs; then, without access to all sites, the
// highlighter run by the popup and by ⌃⇧H. Run `pnpm build`, then `pnpm test:e2e:on-page` with the same settings
// as `pnpm test:e2e` (e2e/README.md).
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BrowserContext, Page, Worker } from 'playwright';
import type { browser } from 'wxt/browser';
import {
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
  readPill,
  report,
  value,
  workerOf,
} from './browser.ts';
import {
  background,
  BAR,
  CARD,
  checked,
  clickWords,
  command,
  connect,
  cutOff,
  drag,
  gone,
  highlightsOf,
  inBar,
  inCard,
  labelled,
  MARK,
  NOTE,
  noteFocused,
  noteValue,
  nothingPainted,
  painted,
  paints,
  partOf,
  partsOf,
  pause,
  press,
  rectsOf,
  registered,
  running,
  SAVED,
  savedId,
  SAY,
  select,
  selectByKeys,
  setHighlights,
  until,
  waitPart,
  textUnder,
} from './page-parts.ts';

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
  '/dense': () => `<title>A dense page</title>
<style>body { margin: 0; background: #fff; color: #111; } @media (prefers-color-scheme: dark) {
body { background: #121214; color: #e8e8ea; } } article { font: 13px/1.2 Helvetica, sans-serif;
max-width: 520px; margin: 0 auto; padding: 24px 12px; text-align: justify; } p { margin: 0; }</style>
</head><body><article>${Array.from({ length: 8 }, () => `<p>${STORY.join(' ')}</p>`).join('\n')}</article>`,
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
addEventListener('popstate', show);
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
  // Playwright turns the back/forward cache off, and Chrome keeps it on.
  context = await grantedThenOptional(
    join(root, 'all'),
    [`${MARFA}/*`, '<all_urls>'],
    [],
    ['--disable-back-forward-cache'],
  );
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
  const covered = mark?.box != null ? await textUnder(article.page, mark.box) : null;
  check(
    'a highlight with a note shows a note mark on its last line, after it, covering no text',
    mark?.box != null &&
      bedEnd !== undefined &&
      mark.box.x >= bedEnd.right &&
      mark.box.y >= bedEnd.top - 4 &&
      mark.box.y <= bedEnd.bottom &&
      covered === '',
    JSON.stringify({ mark: mark?.box, end: bedEnd, covered }),
  );
  await shoot(article.page, 'note-mark');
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
  const darkMark = await waitPart(dark.page, MARK);
  const darkCovered = darkMark?.box != null ? await textUnder(dark.page, darkMark.box) : null;
  check('on a dark page, the note mark covers no text', darkCovered === '', darkCovered ?? '');
  await shoot(dark.page, 'note-mark-dark');
  await dark.page.close();

  // A long page of dense, justified text, where a highlight's end is mid-line.
  const dense = await tabOf(context, worker, '/dense');
  const denseSaved = await saveWith(opener, worker, dense, BED);
  if (denseSaved.id !== null) binned.push({ tab: dense, id: denseSaved.id });
  await clickWords(dense.page, BED);
  await waitPart(dense.page, CARD);
  await press(dense.page, NOTE);
  await dense.page.keyboard.type('Dense.');
  await pause(1_000);
  await dense.page.keyboard.press('Escape');
  for (const scheme of ['light', 'dark'] as const) {
    await dense.page.emulateMedia({ colorScheme: scheme });
    const denseMark = await waitPart(dense.page, MARK);
    const denseEnd = (await rectsOf(dense.page, BED)).at(-1);
    const denseCovered = denseMark?.box != null ? await textUnder(dense.page, denseMark.box) : null;
    check(
      `on dense text (${scheme}), the note mark sits on the highlight's last line and covers no text`,
      denseMark?.box != null &&
        denseEnd !== undefined &&
        denseMark.box.x >= denseEnd.right &&
        denseMark.box.y + denseMark.box.height / 2 > denseEnd.top &&
        denseMark.box.y + denseMark.box.height / 2 < denseEnd.bottom + 4 &&
        denseCovered === '',
      JSON.stringify({ mark: denseMark?.box, end: denseEnd, covered: denseCovered }),
    );
    await shoot(dense.page, `note-mark-dense-${scheme}`);
  }
  await dense.page.close();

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

  // What the owner does in a card as the page navigates in place reaches the highlight of the page they left.
  const left = (await highlightsOf(opener, oneSaved.id))[0]?.id ?? '';
  const becomes = async (field: 'note' | 'color', value: string) =>
    (await until(
      async () => (await itemOf(worker, left)).properties[field],
      (held) => held === value,
      5_000,
    )) === value;
  const openCardOnOne = async () => {
    await one.page.click('#one');
    await until(
      () => paints(one.page),
      (all) => Object.values(all).flat().includes(SPA['/spa/one']),
    );
    await clickWords(one.page, SPA['/spa/one']);
    await waitPart(one.page, CARD);
  };
  const writeNote = async (words: string) => {
    await press(one.page, NOTE);
    await one.page.keyboard.type(words);
  };
  await openCardOnOne();
  await writeNote('Read by the sea');
  await one.page.click('#two');
  check(
    'a note typed just before a link moves the page in place is saved',
    await becomes('note', 'Read by the sea'),
  );
  await openCardOnOne();
  await one.page.evaluate(() => {
    const follow = () => document.querySelector<HTMLAnchorElement>('#two')?.click();
    addEventListener('click', () => setTimeout(follow), { capture: true, once: true });
  });
  await press(one.page, inCard('Pink'));
  check('and a color pressed as the page moves', await becomes('color', 'pink'));

  // A write that fails once its card has closed: the page says so, whether or not it moved.
  const saidAfter = async (close: () => Promise<void>) => {
    await openCardOnOne();
    await cutOff(worker, 'writes');
    await writeNote(', twice');
    await close();
    const said = await readPill(one.page);
    await clearPill(one.page);
    await cutOff(worker, 'none');
    return said;
  };
  const saidStayed = await saidAfter(() => one.page.keyboard.press('Escape'));
  const saidMoved = await saidAfter(() => one.page.click('#two'));
  check(
    'a note Marfa can’t be reached for after its card closed says so on the page, moved or not',
    saidMoved === 'The highlight’s note may not have been saved / Can’t connect to your Marfa.' &&
      saidStayed === saidMoved,
    JSON.stringify({ saidMoved, saidStayed }),
  );
  await openCardOnOne();
  await press(one.page, labelled('Delete Highlight'));
  await one.page.evaluate(() => {
    history.back();
  });
  const deleted = await until(
    async () => (await itemOf(worker, left)).state,
    (state) => state === 'trashed',
    5_000,
  );
  check('a highlight deleted just before Back goes to the Bin', deleted === 'trashed', deleted);

  // The saved page left for one that isn't stays in Chrome's back/forward cache, where it can't answer the worker.
  await one.page.evaluate(() => {
    addEventListener('pageshow', (event) => {
      document.title = `cached: ${String(event.persisted)}`;
    });
  });
  await one.page.goto(`${SITE}/unsaved`);
  await until(
    () => running(worker, one.tabId),
    (yes) => yes,
  );
  await one.page.evaluate((words) => {
    history.pushState(null, '', '/spa/two');
    document.body.textContent = words;
  }, SPA['/spa/two']);
  const fromUnsaved = await until(
    () => paints(one.page),
    (all) => painted(all, 'yellow', SPA['/spa/two']),
  );
  await one.page.evaluate(() => {
    history.go(-2);
  });
  const title = await until(
    () => one.page.title(),
    (each) => each.startsWith('cached'),
  );
  check(
    'a page that navigates in place after a saved one went into Chrome’s cache gets its highlights',
    painted(fromUnsaved, 'yellow', SPA['/spa/two']) && title === 'cached: true',
    JSON.stringify({ fromUnsaved, title }),
  );
  await one.page.close();

  // Left through a link to another saved page with a note Marfa hasn't answered, the page never gets the answer.
  const leaving = await tabOf(context, worker, '/spa/two');
  const onTwo = (await highlightsOf(opener, twoSaved.id))[0]?.id ?? '';
  const noteOnTwo = async (words: string) => {
    await clickWords(leaving.page, SPA['/spa/two']);
    await waitPart(leaving.page, CARD);
    await press(leaving.page, NOTE);
    await leaving.page.keyboard.press('ControlOrMeta+A');
    await leaving.page.keyboard.type(words);
  };
  const reaches = (words: string) =>
    until(
      async () => (await itemOf(worker, onTwo)).properties.note,
      (note) => note === words,
      5_000,
    );
  await until(
    () => paints(leaving.page),
    (all) => painted(all, 'yellow', SPA['/spa/two']),
  );
  await leaving.page.evaluate(() => {
    addEventListener('pageshow', (event) => {
      document.title = `cached: ${String(event.persisted)}`;
    });
    const link = Object.assign(document.createElement('a'), { id: 'away', href: '/article' });
    link.textContent = 'Away';
    document.querySelector('nav')?.append(link);
  });
  await cutOff(worker, 'answers');
  await noteOnTwo('Left by a link');
  const follow = async () => {
    await leaving.page.click('#away');
    await leaving.page.waitForURL(`${SITE}/article`);
  };
  await follow();
  await until(
    () => paints(leaving.page),
    (all) => Object.values(all).flat().length > 0,
  );
  const reached = await reaches('Left by a link');
  await cutOff(worker, 'none');
  await leaving.page.evaluate(() => {
    history.back();
  });
  const cached = await until(
    () => leaving.page.title(),
    (each) => each.startsWith('cached'),
  );
  const saidBack = await readPill(leaving.page);
  await clearPill(leaving.page);
  await noteOnTwo('Written after Back');
  await follow();
  const next = await reaches('Written after Back');
  check(
    'a note unanswered as a link left the page: after Back the page says so, and the next, typed just before the link, saves',
    cached === 'cached: true' &&
      saidBack === 'The highlight’s note may not have been saved / Your Marfa didn’t answer.' &&
      next === 'Written after Back',
    JSON.stringify({ cached, reached, saidBack, next }),
  );
  await leaving.page.close();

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
  // Chrome refuses to run a script once access to the tab has ended, as after a visit to another site.
  const readable = (allowed: boolean) =>
    worker.evaluate(
      async ({ tabId, allowed }) => {
        const scope = globalThis as unknown as { runs?: typeof chrome.scripting.executeScript };
        scope.runs ??= chrome.scripting.executeScript;
        chrome.scripting.executeScript = allowed
          ? scope.runs
          : () => Promise.reject(new Error('Cannot access contents of the page.'));
        await chrome.tabs.sendMessage(tabId, { kind: 'marfa-for-chrome.refresh' });
      },
      { tabId: fresh.tabId, allowed },
    );
  const barOn = async (words: string) => {
    await pause(1_000);
    await selectByKeys(fresh.page, words);
    await pause(500);
    return (await partsOf(fresh.page)).some(BAR);
  };
  await readable(false);
  const unread = { bar: await barOn('this page'), paints: await paints(fresh.page) };
  await readable(true);
  const read = { bar: await barOn('saves this') };
  check(
    'once access to the tab has ended, the page keeps its highlights without the bar, which comes back with access',
    !unread.bar &&
      Object.values(unread.paints).flat().includes('Nobody saves this page.') &&
      read.bar,
    JSON.stringify({ unread, read }),
  );
  await disconnect(context, binned.splice(0));
} finally {
  await context?.close();
  site.close();
  await rm(root, { recursive: true, force: true });
}

report();
