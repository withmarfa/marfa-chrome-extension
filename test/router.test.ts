import { describe, expect, it, vi } from 'vitest';
import type { Request } from '../lib/messages';
import { listener } from '../lib/router';

const EXTENSION = {
  id: 'mkcmhkdbkmdahgcomfagibpelcbfande',
  origin: 'chrome-extension://mkcmhkdbkmdahgcomfagibpelcbfande/',
};
const PAGE = { id: EXTENSION.id, url: `${EXTENSION.origin}connect.html`, tab: { id: 4 } };
const CONTENT = { id: EXTENSION.id, url: 'https://news.example/story', tab: { id: 7 } };

const EVERY_REQUEST: Request[] = [
  { kind: 'status' },
  { kind: 'begin', begin: { purpose: 'connect', origin: 'https://marfa.example.com' } },
  { kind: 'finish', answer: null },
  { kind: 'refresh-profile' },
  { kind: 'disconnect' },
  { kind: 'change-address' },
  { kind: 'kinds' },
  { kind: 'page-values', tabId: 7 },
];

function routed(ready: Promise<void> = Promise.resolve()) {
  const answer = vi.fn((request: Request) => Promise.resolve(request.kind));
  return { answer, listen: listener({ answer, ready, extension: EXTENSION }) };
}

describe('the worker’s messages', () => {
  it.each(EVERY_REQUEST)('refuses $kind from a content script', (request) => {
    const { answer, listen } = routed();
    const reply = vi.fn();
    expect(listen(request, CONTENT, reply)).toBe(false);
    expect(answer).not.toHaveBeenCalled();
    expect(reply).not.toHaveBeenCalled();
  });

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
