import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Request } from '../lib/messages';
import type { PageValues } from '../lib/page-values';
import { listener } from '../lib/router';
import { answerer, type WorkerDeps, type WorkerSession } from '../lib/worker';
import { WrittenText } from '../lib/written';
import { lookupMemory, MemoryArea } from './fakes';
import { NO_SELECTION } from '../lib/selection';

const EXTENSION = {
  id: 'mkcmhkdbkmdahgcomfagibpelcbfande',
  origin: 'chrome-extension://mkcmhkdbkmdahgcomfagibpelcbfande/',
};
const PAGE = { id: EXTENSION.id, url: `${EXTENSION.origin}connect.html`, tab: { id: 4 } };
const CONTENT = { id: EXTENSION.id, url: 'https://news.example/story', tab: { id: 7 } };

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
    draft: { id: ITEM, note: '', tier: 'library', collection: null, tags: [], articleText: false },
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
};
const EVERY_REQUEST: Request[] = Object.values(SAMPLES);

function routed(ready: Promise<void> = Promise.resolve()) {
  const answer = vi.fn((request: Request) => Promise.resolve(request.kind));
  return { answer, listen: listener({ answer, ready, extension: EXTENSION }) };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the worker’s messages', () => {
  it.each(EVERY_REQUEST)('refuses $kind from a content script', (request) => {
    const { answer, listen } = routed();
    const reply = vi.fn();
    expect(listen(request, CONTENT, reply)).toBe(false);
    expect(answer).not.toHaveBeenCalled();
    expect(reply).not.toHaveBeenCalled();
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
        image: vi.fn(() => ({
          fetch: refused,
          inPage: refused,
          mayReach: refused,
          hasAccess: refused,
        })),
        written: new WrittenText(new MemoryArea()),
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
