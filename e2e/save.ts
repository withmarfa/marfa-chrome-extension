// Saves through the built extension's service worker into a real Marfa, from Chromium: a page, found again by
// another way of writing its address, edits with a conflict, Article text on and off, Move to Bin and Undo, a
// link, and images by each way the worker gets their bytes. Run `pnpm build`, then `pnpm test:e2e:save` with the
// same settings as `pnpm test:e2e` (e2e/README.md).
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { components } from '@withmarfa/client';
import type { BrowserContext, Page, Worker } from 'playwright';
import type { browser } from 'wxt/browser';
import type { Answers, Reply, Request } from '../lib/messages.ts';
import { uuidv7 } from '../lib/uuid.ts';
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

const root = await mkdtemp(join(tmpdir(), 'marfa-chrome-e2e-save-'));
// An image on another host that lets the page read it, but not the extension, which has no access to that host.
const askedFrom: string[] = [];
const other = await listen((request, response) => {
  askedFrom.push(request.headers.origin ?? '');
  response
    .writeHead(200, {
      'Content-Type': 'image/png',
      'Access-Control-Allow-Origin': request.headers.origin?.startsWith('http://127.0.0.1:')
        ? request.headers.origin
        : 'http://127.0.0.1',
    })
    .end(PIXEL);
});
const otherImage = `http://localhost:${String(portOf(other))}/cross.png`;
const site = await listen((request, response) => {
  const path = new URL(request.url ?? '/', 'http://x').pathname;
  const base = `http://127.0.0.1:${String(portOf(site))}`;
  if (path === '/pixel.png') {
    response.writeHead(200, { 'Content-Type': 'image/png' }).end(PIXEL);
  } else if (path === '/drawing.svg') {
    response
      .writeHead(200, { 'Content-Type': 'image/svg+xml' })
      .end('<svg xmlns="http://www.w3.org/2000/svg"/>');
  } else if (path === '/not-image') {
    response.writeHead(200, { 'Content-Type': 'text/html' }).end('<p>Not an image.</p>');
  } else {
    response.writeHead(200, { 'Content-Type': 'text/html' }).end(`<!doctype html>
<html lang="en"><head><title>The river in spring</title>
<link rel="canonical" href="${base}/story">
<meta property="og:title" content="The river in spring">
<meta name="author" content="Ada Lovelace">
</head><body><article><h1>The river in spring</h1>${PARAGRAPHS}
<img src="/pixel.png" alt="A red dot"></article></body></html>`);
  }
});
const SITE = `http://127.0.0.1:${String(portOf(site))}`;
let context: BrowserContext | undefined;

/** Asks the worker from one of the extension's pages, as the popup and the menu do. */
async function ask<R extends Request>(page: Page, request: R): Promise<Reply<R['kind']>> {
  return page.evaluate(
    (request) => chrome.runtime.sendMessage<unknown, Reply<R['kind']>>(request),
    request,
  );
}

async function value<R extends Request>(page: Page, request: R): Promise<Answers[R['kind']]> {
  const reply = await ask(page, request);
  if (reply.ok) return reply.value;
  throw new Error(`${request.kind}: ${JSON.stringify(reply)}`);
}

/** Calls Marfa directly with the extension's own token, as another device would. */
async function marfa(
  worker: Worker,
  method: string,
  path: string,
  body?: object,
): Promise<unknown> {
  return worker.evaluate(
    async ({ marfa, method, path, body }) => {
      const { tokens } = await chrome.storage.local.get<{ tokens: { access_token: string } }>(
        'tokens',
      );
      const response = await fetch(`${marfa}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${tokens.access_token}`,
          'Content-Type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return response.json() as Promise<unknown>;
    },
    { marfa: MARFA, method, path, body },
  );
}

async function itemOf(worker: Worker, id: string): Promise<Item> {
  const read = (await marfa(worker, 'GET', `/items/${id}`)) as { item: Item };
  return read.item;
}

const text = (value: unknown) => (typeof value === 'string' ? value : '');

try {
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
  check('connects to Marfa', true);

  const tab = await context.newPage();
  await tab.goto(`${SITE}/story?utm_source=feed`);
  const pages = await openPage(context, 'settings.html');
  const tabId = await pages.evaluate(async () => {
    const tabs = await chrome.tabs.query({});
    return tabs.find((each) => each.url?.includes('/story'))?.id ?? -1;
  });

  const read = await value(pages, { kind: 'page-values', tabId });
  if (!read.readable) throw new Error('The page could not be read.');
  const page = read.page;
  check(
    'reads the page, its canonical address and its article',
    page.canonical === `${SITE}/story` && (page.article.article?.wordCount ?? 0) > 100,
    JSON.stringify(page).slice(0, 300),
  );
  const address = { address: page.address, canonical: page.canonical };
  const fresh = await value(pages, { kind: 'lookup', tabId, page: address });
  check('a page not saved yet is Ready', fresh.state === 'ready', JSON.stringify(fresh));

  const collection = await value(pages, {
    kind: 'new-collection',
    title: `Saving test ${new Date().toISOString()}`,
    id: uuidv7(),
  });
  const listed = await value(pages, { kind: 'collections', query: collection.title ?? '' });
  check(
    'Find a Collection finds the new collection',
    listed.some((each) => each.id === collection.id),
    JSON.stringify(listed),
  );

  const draft = {
    id: uuidv7(),
    highlight: uuidv7(),
    note: 'Read on the train',
    tier: 'feed' as const,
    collection: collection.id,
    tags: ['saving-test'],
    articleText: false,
  };
  const saved = await value(pages, { kind: 'save-page', tabId, page, draft });
  const id = saved.page.id;
  check(
    'saves the page in one item, with its note, collection and tags',
    !saved.existing && id === draft.id && saved.page.type === 'core.bookmark',
    JSON.stringify(saved),
  );
  let item = await itemOf(worker, id);
  check(
    'Marfa holds the canonical address, the tier and the collection',
    item.properties.url === `${SITE}/story` &&
      item.tier === 'feed' &&
      item.edges?.['in-collection']?.data[0]?.to_id === collection.id,
    JSON.stringify(item).slice(0, 400),
  );
  const tags = await value(pages, { kind: 'tags' });
  check(
    'the tag is among the owner’s tags',
    tags.some((each) => each.tag === 'saving-test'),
  );

  const variant = { address: `${SITE}/story/?utm_source=newsletter#top`, canonical: null };
  const again = await value(pages, { kind: 'lookup', tabId, page: variant });
  check(
    'finds the page again by another way of writing its address',
    again.state === 'saved' &&
      again.page.id === id &&
      again.page.note === 'Read on the train' &&
      again.page.collection === collection.id &&
      again.page.tags.includes('saving-test'),
    JSON.stringify(again),
  );
  const twice = await value(pages, {
    kind: 'save-page',
    tabId,
    page,
    draft: { ...draft, id: uuidv7() },
  });
  check(
    'saving it again answers the saved page',
    twice.existing && twice.page.id === id,
    JSON.stringify(twice),
  );

  const version = saved.page.version;
  const edit = (
    change: Extract<Request, { kind: 'edit-page' }>['edit']['change'],
    at = version,
    type = 'core.bookmark',
  ) => value(pages, { kind: 'edit-page', edit: { id, version: at, type, change, page } });
  await marfa(worker, 'PATCH', `/items/${id}`, {
    properties: { title: 'Renamed elsewhere' },
    version,
    version_match: 'exact',
  });
  const edited = await edit({ field: 'tier', tier: 'library' });
  item = await itemOf(worker, id);
  check(
    'an edit after a change elsewhere reads again and keeps both',
    edited.version === version + 2 &&
      item.tier === 'library' &&
      item.properties.title === 'Renamed elsewhere',
    JSON.stringify({ edited, tier: item.tier, title: item.properties.title }),
  );

  const both = await Promise.all([
    edit({ field: 'note', note: 'Finished it' }),
    edit({ field: 'collection', collection: null }),
    edit({ field: 'tags', add: ['river'], remove: ['saving-test'] }),
  ]);
  item = await itemOf(worker, id);
  const afterEdits = await value(pages, { kind: 'lookup', tabId, page: address });
  if (afterEdits.state !== 'saved') throw new Error('The page went missing.');
  check(
    'quick edits from an old version all land',
    item.properties.notes === 'Finished it' &&
      afterEdits.page.collection === null &&
      afterEdits.page.tags.join() === 'river',
    JSON.stringify({ both, notes: item.properties.notes, after: afterEdits.page }),
  );

  const current = afterEdits.page;
  const on = await edit({ field: 'article', on: true }, current.version, current.type);
  item = await itemOf(worker, id);
  check(
    'Article text on makes the same item an Article, keeping the title changed elsewhere',
    on.type === 'core.media.article' &&
      item.type === 'core.media.article' &&
      text(item.properties.body).includes('The river ran high') &&
      item.properties.title === 'Renamed elsewhere' &&
      item.properties.notes === 'Finished it',
    JSON.stringify(item).slice(0, 400),
  );
  const off = await edit({ field: 'article', on: false }, on.version, on.type);
  item = await itemOf(worker, id);
  check(
    'Article text off makes it a Bookmark again and removes only the text',
    off.type === 'core.bookmark' &&
      item.type === 'core.bookmark' &&
      item.properties.body === undefined &&
      text(off.removed?.body) !== '' &&
      item.properties.title === 'Renamed elsewhere',
    JSON.stringify({ off, properties: item.properties }).slice(0, 400),
  );
  const undo = await edit(
    { field: 'article', on: true, restore: off.removed ?? {} },
    off.version,
    off.type,
  );
  item = await itemOf(worker, id);
  check(
    'Undo puts the same text back',
    undo.type === 'core.media.article' && item.properties.body === off.removed?.body,
  );
  const found = (await marfa(worker, 'POST', '/items/addresses', {
    addresses: [`${SITE}/story`],
    state: ['active', 'archived', 'trashed'],
  })) as { data: { items: { id: string }[] }[] };
  const holding = found.data[0]?.items ?? [];
  check(
    'it is still one item',
    holding.length === 1 && holding[0]?.id === id,
    JSON.stringify(found),
  );

  const bin = () => value(pages, { kind: 'bin', tabId, address: page.address, id });
  const restore = () => value(pages, { kind: 'restore', tabId, address: page.address, id });
  await bin();
  const inBin = await value(pages, { kind: 'lookup', tabId, page: address });
  check('Move to Bin puts the page in the Bin', inBin.state === 'binned');
  const binnedAgain = await bin();
  check(
    'Move to Bin sent again, as after a lost answer, is done',
    binnedAgain.highlights === 0 && binnedAgain.others === 0,
  );
  await restore();
  check(
    'Restore sent again, as after a lost answer, is done',
    (await restore()).state === 'active',
  );
  const back = await value(pages, { kind: 'lookup', tabId, page: address });
  check('Undo brings it back', back.state === 'saved' && back.page.id === id);

  const from = { address: page.address, title: 'The river in spring' };
  const link = await value(pages, {
    kind: 'save-link',
    link: { address: `${SITE}/next-story`, text: 'The next story' },
    page: from,
  });
  item = await itemOf(worker, link.id);
  check(
    'Save Link saves the link with its text and where it was found',
    item.properties.url === `${SITE}/next-story` &&
      item.properties.title === 'The next story' &&
      item.properties.source_url === page.address,
    JSON.stringify(item.properties),
  );

  const made = [id, link.id];
  const images = [
    ['on the page’s own site, from the worker', `${SITE}/pixel.png`, 'A red dot'],
    ['in a data: address', `data:image/png;base64,${PIXEL.toString('base64')}`, null],
    ['on a site only the page may read, from inside the page', otherImage, null],
  ] as const;
  for (const [name, imageAddress, alt] of images) {
    const reply = await ask(pages, {
      kind: 'save-image',
      tabId,
      image: { address: imageAddress, alt },
      page: from,
    });
    if (!reply.ok) {
      check(`Save Image ${name}`, false, JSON.stringify(reply));
      continue;
    }
    made.push(reply.value.id);
    item = await itemOf(worker, reply.value.id);
    check(
      `Save Image ${name}`,
      item.type === 'core.file.image' &&
        text(item.properties.blob_ref) !== '' &&
        item.properties.mime_type === 'image/png' &&
        (item.properties.url === imageAddress) === !imageAddress.startsWith('data:'),
      JSON.stringify(item.properties),
    );
  }
  check(
    'the image only the page may read came from inside the page',
    askedFrom.includes(`chrome-extension://${EXTENSION_ID}`) && askedFrom.includes(SITE),
    JSON.stringify(askedFrom),
  );
  for (const [name, path] of [
    ['an SVG', '/drawing.svg'],
    ['a page that is no image', '/not-image'],
  ] as const) {
    const reply = await ask(pages, {
      kind: 'save-image',
      tabId,
      image: { address: `${SITE}${path}`, alt: null },
      page: from,
    });
    check(
      `Save Image refuses ${name}`,
      !reply.ok && reply.problem?.kind === 'not-image',
      JSON.stringify(reply),
    );
  }

  for (const each of made) {
    await value(pages, { kind: 'bin', tabId, address: page.address, id: each });
  }

  const settings = await openPage(context, 'settings.html');
  await settings.click('[data-action="disconnect"]');
  await settings.locator('[data-note]:not(:empty)').waitFor();
  const note = await settings.locator('[data-note]').innerText();
  check('Disconnect revokes the app at Marfa', note.startsWith('Disconnected. Your Marfa'), note);
} finally {
  await context?.close();
  site.close();
  other.close();
  await rm(root, { recursive: true, force: true });
}

report();
