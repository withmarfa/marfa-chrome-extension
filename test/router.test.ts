import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Request } from '../lib/messages';
import type { PageValues } from '../lib/page-values';
import { listener, type FromTab } from '../lib/router';
import { ShownPages } from '../lib/shown-pages';
import { answerer, type WorkerDeps, type WorkerSession } from '../lib/worker';
import { WrittenText } from '../lib/written';
import { lookupMemory, MemoryArea } from './fakes';
import { NO_SELECTION } from '../lib/selection';

const EXTENSION = {
  id: 'mkcmhkdbkmdahgcomfagibpelcbfande',
  origin: 'chrome-extension://mkcmhkdbkmdahgcomfagibpelcbfande/',
};
const PAGE = { id: EXTENSION.id, url: `${EXTENSION.origin}connect.html`, tab: { id: 4 } };
const CONTENT = {
  id: EXTENSION.id,
  url: 'https://news.example/story',
  frameId: 0,
  documentId: 'a-document',
  tab: { id: 7 },
};

const ITEM = '019b2f00-0000-7000-8000-000000000001';
const STORY = 'https://news.example/story';
const VALUES: PageValues = {
  address: STORY,
  canonical: null,
  title: 'A story',
  description: null,
  author: null,
  published: null,
  image: null,
  language: null,
  siteName: null,
  favicon: null,
  selection: NO_SELECTION,
  article: { article: null, reason: 'empty' },
};
const FROM = { address: STORY, title: 'A story' };
const TAB: FromTab = { tabId: 7, url: STORY, document: 'a-document' };

const SAMPLES: { [K in Request['kind']]: Extract<Request, { kind: K }> } = {
  status: { kind: 'status' },
  begin: { kind: 'begin', begin: { purpose: 'connect', origin: 'https://marfa.example.com' } },
  finish: { kind: 'finish', answer: null },
  'refresh-profile': { kind: 'refresh-profile' },
  disconnect: { kind: 'disconnect' },
  'change-address': { kind: 'change-address' },
  kinds: { kind: 'kinds' },
  'page-values': { kind: 'page-values', tabId: 7 },
  'page-picture': { kind: 'page-picture', tabId: 7, page: { image: null, favicon: null } },
  lookup: { kind: 'lookup', tabId: 7, page: { address: STORY, canonical: null } },
  'save-page': {
    kind: 'save-page',
    tabId: 7,
    page: VALUES,
    draft: {
      id: ITEM,
      highlight: ITEM,
      note: '',
      tier: 'library',
      collection: null,
      tags: [],
      articleText: false,
    },
  },
  'edit-page': {
    kind: 'edit-page',
    edit: {
      id: ITEM,
      version: 1,
      type: 'core.bookmark',
      change: { field: 'tier', tier: 'feed' },
      page: VALUES,
    },
  },
  bin: { kind: 'bin', tabId: 7, address: STORY, id: ITEM },
  restore: { kind: 'restore', tabId: 7, address: STORY, ids: [ITEM] },
  collections: { kind: 'collections' },
  'new-collection': { kind: 'new-collection', title: 'Reading', id: ITEM },
  tags: { kind: 'tags' },
  'set-type': { kind: 'set-type', of: 'link', type: 'core.bookmark' },
  'save-link': { kind: 'save-link', link: { address: `${STORY}/next`, text: null }, page: FROM },
  'save-image': {
    kind: 'save-image',
    tabId: 7,
    image: { address: `${STORY}/picture.png`, alt: null },
    page: FROM,
  },
  highlights: { kind: 'highlights', pageId: ITEM },
  'page-highlights': { kind: 'page-highlights' },
  'add-highlight': {
    kind: 'add-highlight',
    highlight: {
      id: ITEM,
      quote: { exact: 'A story', prefix: '', suffix: '', start: 0, end: 7 },
      text: 'A story',
    },
  },
  'change-highlight': {
    kind: 'change-highlight',
    id: ITEM,
    change: { field: 'color', color: 'blue' },
  },
  'delete-highlight': { kind: 'delete-highlight', id: ITEM },
};
const EVERY_REQUEST: Request[] = Object.values(SAMPLES);
/** The highlights of the page the content script is in, and nothing else. */
const FOR_CONTENT_SCRIPTS: string[] = [
  'page-highlights',
  'add-highlight',
  'change-highlight',
  'delete-highlight',
];
const FOR_PAGES_ONLY = EVERY_REQUEST.filter(
  (request) => !FOR_CONTENT_SCRIPTS.includes(request.kind),
);
const FOR_BOTH = EVERY_REQUEST.filter((request) => FOR_CONTENT_SCRIPTS.includes(request.kind));

function routed(ready: Promise<void> = Promise.resolve()) {
  const answer = vi.fn<(request: Request, tab?: FromTab) => Promise<unknown>>((request) =>
    Promise.resolve(request.kind),
  );
  return { answer, listen: listener({ answer, ready, extension: EXTENSION }) };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the worker’s messages', () => {
  it.each(FOR_PAGES_ONLY)('refuses $kind from a content script', (request) => {
    const { answer, listen } = routed();
    const reply = vi.fn();
    expect(listen(request, CONTENT, reply)).toBe(false);
    expect(answer).not.toHaveBeenCalled();
    expect(reply).not.toHaveBeenCalled();
  });

  it.each(FOR_BOTH)(
    'answers $kind from a content script in the top frame, for the page Chrome says it is in',
    async (request) => {
      const { answer, listen } = routed();
      const reply = vi.fn();
      expect(listen(request, CONTENT, reply)).toBe(true);
      await vi.waitFor(() => {
        expect(reply).toHaveBeenCalledWith({ ok: true, value: request.kind });
      });
      expect(answer).toHaveBeenCalledWith(request, TAB);
    },
  );

  it.each([
    ['in a frame', { ...CONTENT, frameId: 3 }],
    ['with no frame', { ...CONTENT, frameId: undefined }],
    ['with no document ID', { ...CONTENT, documentId: undefined }],
    ['with no tab ID', { ...CONTENT, tab: {} }],
    ['with no address', { ...CONTENT, url: undefined }],
    ['with an address that is not the web', { ...CONTENT, url: 'about:blank' }],
    [
      'whose tab shows another site',
      { ...CONTENT, tab: { id: 7, url: 'https://bank.example/account' } },
    ],
  ])('refuses a content script %s', (_, sender) => {
    const { answer, listen } = routed();
    expect(listen({ kind: 'page-highlights' }, sender, vi.fn())).toBe(false);
    expect(answer).not.toHaveBeenCalled();
  });

  it('takes the address the tab shows, which moves with history.pushState', async () => {
    const { answer, listen } = routed();
    const moved = `${STORY}/next`;
    listen({ kind: 'page-highlights' }, { ...CONTENT, tab: { id: 7, url: moved } }, vi.fn());
    await vi.waitFor(() => {
      expect(answer).toHaveBeenCalledWith({ kind: 'page-highlights' }, { ...TAB, url: moved });
    });
  });

  it('never hands a page an address or a document from the message', async () => {
    const { answer, listen } = routed();
    const forged = {
      kind: 'page-highlights',
      address: 'https://bank.example/',
      tabId: 1,
      documentId: 'another-document',
    };
    listen(forged, CONTENT, vi.fn());
    await vi.waitFor(() => {
      expect(answer).toHaveBeenCalledWith(forged, TAB);
    });
  });

  it.each(FOR_BOTH)('answers $kind from the extension’s pages with no tab', async (request) => {
    const { answer, listen } = routed();
    expect(listen(request, PAGE, vi.fn())).toBe(true);
    await vi.waitFor(() => {
      expect(answer).toHaveBeenCalledWith(request, undefined);
    });
  });

  it.each(EVERY_REQUEST)(
    'fetches nothing a page names for a content script, whatever it asks ($kind)',
    async (request) => {
      const fetch = vi.fn(() => Promise.reject(new Error('Fetched.')));
      vi.stubGlobal('fetch', fetch);
      const refused = () => Promise.reject(new Error('Not here.'));
      const session = {
        status: vi.fn(refused),
        begin: vi.fn(refused),
        finish: vi.fn(refused),
        loadUsername: vi.fn(refused),
        disconnect: vi.fn(refused),
        withMarfa: vi.fn(refused),
      } satisfies WorkerSession;
      const deps = {
        sync: { get: vi.fn(() => Promise.resolve({})), set: vi.fn() },
        readPage: vi.fn(() => Promise.resolve({ readable: false as const })),
        showIcon: vi.fn(refused),
        paint: vi.fn(refused),
        paintSamePage: vi.fn(refused),
        image: vi.fn(() => ({
          fetch: refused,
          inPage: refused,
          mayReach: refused,
          hasAccess: refused,
        })),
        written: new WrittenText(new MemoryArea()),
        shownPages: new ShownPages(new MemoryArea()),
        ...lookupMemory(),
      } satisfies WorkerDeps;
      const answer = answerer(session, deps);
      const listen = listener({ answer, ready: Promise.resolve(), extension: EXTENSION });
      const reply = vi.fn();
      if (listen(request, CONTENT, reply)) {
        await vi.waitFor(() => {
          expect(reply).toHaveBeenCalled();
        });
      }
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it('refuses a sender that is not this extension', () => {
    const { answer, listen } = routed();
    expect(listen({ kind: 'status' }, { ...PAGE, id: 'another' }, vi.fn())).toBe(false);
    expect(answer).not.toHaveBeenCalled();
  });

  it('answers the extension’s own pages, once the tokens are out of content scripts’ reach', async () => {
    let restricted: () => void = () => undefined;
    const { answer, listen } = routed(new Promise((resolve) => (restricted = resolve)));
    const reply = vi.fn();
    expect(listen({ kind: 'status' }, PAGE, reply)).toBe(true);
    await Promise.resolve();
    expect(answer).not.toHaveBeenCalled();
    restricted();
    await vi.waitFor(() => {
      expect(reply).toHaveBeenCalledWith({ ok: true, value: 'status' });
    });
  });

  it('answers nothing when the tokens cannot be kept from content scripts', async () => {
    const { answer, listen } = routed(Promise.reject(new Error('Not supported.')));
    const reply = vi.fn();
    listen({ kind: 'status' }, PAGE, reply);
    await vi.waitFor(() => {
      expect(reply).toHaveBeenCalledWith({ ok: false, problem: null, signedOut: false });
    });
    expect(answer).not.toHaveBeenCalled();
  });
});
