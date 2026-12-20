import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Request } from '../lib/messages';
import { listener } from '../lib/router';
import { answerer, type WorkerDeps, type WorkerSession } from '../lib/worker';

const EXTENSION = {
  id: 'mkcmhkdbkmdahgcomfagibpelcbfande',
  origin: 'chrome-extension://mkcmhkdbkmdahgcomfagibpelcbfande/',
};
const PAGE = { id: EXTENSION.id, url: `${EXTENSION.origin}connect.html`, tab: { id: 4 } };
const CONTENT = { id: EXTENSION.id, url: 'https://news.example/story', tab: { id: 7 } };

const SAMPLES: { [K in Request['kind']]: Extract<Request, { kind: K }> } = {
  status: { kind: 'status' },
  begin: { kind: 'begin', begin: { purpose: 'connect', origin: 'https://marfa.example.com' } },
  finish: { kind: 'finish', answer: null },
  'refresh-profile': { kind: 'refresh-profile' },
  disconnect: { kind: 'disconnect' },
  'change-address': { kind: 'change-address' },
  kinds: { kind: 'kinds' },
  'page-values': { kind: 'page-values', tabId: 7 },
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
