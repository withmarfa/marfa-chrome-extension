import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchInPage, fetchPageResource, isLocalHost, mayFetchInPage } from '../lib/page-fetch';

const TAB = 'https://news.example/story';

function image(type = 'image/png', url = '') {
  const response = new Response('image', { headers: { 'content-type': type } });
  Object.defineProperty(response, 'url', { value: url });
  return response;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A `fetch` that answers only when its signal aborts, and the signal `AbortSignal.timeout` gives it. */
function stalled() {
  const timeout = new AbortController();
  const timeoutFor = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeout.signal);
  const fetch = vi.fn(
    (_: URL, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => {
          reject(init.signal?.reason as Error);
        });
      }),
  );
  vi.stubGlobal('fetch', fetch);
  return {
    timeoutFor,
    expire: () => {
      timeout.abort(new DOMException('The operation timed out.', 'TimeoutError'));
    },
  };
}

describe('a request that never answers', () => {
  it('ends after two minutes from the worker', async () => {
    const { timeoutFor, expire } = stalled();
    const asked = fetchPageResource('https://images.example/a.png', TAB);
    expect(timeoutFor).toHaveBeenCalledWith(120_000);
    expire();
    await expect(asked).rejects.toMatchObject({ name: 'TimeoutError' });
  });

  it('ends after two minutes inside the page', async () => {
    const { timeoutFor, expire } = stalled();
    const asked = fetchInPage('https://images.example/a.png', 100);
    expect(timeoutFor).toHaveBeenCalledWith(120_000);
    expire();
    expect(await asked).toEqual({ failed: 'unavailable' });
  });
});

describe('fetchPageResource', () => {
  it('asks without cookies or a referrer', async () => {
    const fetch = vi.fn(() => Promise.resolve(image()));
    vi.stubGlobal('fetch', fetch);
    await fetchPageResource('https://images.example/a.png', TAB);
    expect(fetch).toHaveBeenCalledWith(new URL('https://images.example/a.png'), {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      redirect: 'error',
      signal: expect.any(AbortSignal) as unknown,
    });
  });

  it.each(['javascript:alert(1)', 'file:///etc/hosts', 'chrome://settings', 'nonsense'])(
    'refuses %s',
    async (address) => {
      const fetch = vi.fn();
      vi.stubGlobal('fetch', fetch);
      await expect(fetchPageResource(address, TAB)).rejects.toThrow(TypeError);
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it.each([
    'http://127.0.0.1/a.png',
    'http://0x7f.1/a.png',
    'http://2130706433/a.png',
    'http://localhost:8080/a.png',
    'http://printer.local/a.png',
    'http://192.168.1.1/a.png',
    'http://10.0.0.5/a.png',
    'http://172.20.0.1/a.png',
    'http://169.254.169.254/latest/meta-data',
    'http://0.0.0.0/a.png',
    'http://[::1]/a.png',
    'http://[fe80::1]/a.png',
    'http://[fd00::5]/a.png',
    'http://[::ffff:127.0.0.1]/a.png',
    'http://100.101.102.103/a.png',
    'http://router/a.png',
    'http://nas.home.arpa/a.png',
    'http://build.internal/a.png',
    'http://printer.lan./a.png',
  ])('refuses %s from a page on the internet, before asking', async (address) => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await expect(fetchPageResource(address, TAB)).rejects.toThrow(/local network/);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('fetches from the local network for a page that is on it', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(image())),
    );
    await expect(
      fetchPageResource('http://192.168.1.20/a.png', 'http://localhost:3000/'),
    ).resolves.toBeInstanceOf(Response);
  });

  it('refuses a redirect, so no hop is requested before its address is checked', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    );
    await expect(fetchPageResource('https://images.example/a.png', TAB)).rejects.toThrow(TypeError);
  });

  it.each(['text/html', 'application/json', ''])('refuses an answer of type “%s”', async (type) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(image(type))),
    );
    await expect(fetchPageResource('https://images.example/a.png', TAB)).rejects.toThrow(TypeError);
  });

  it('answers an image', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(image('Image/WebP; charset=binary'))),
    );
    const response = await fetchPageResource('https://images.example/a.webp', TAB);
    expect(await response.text()).toBe('image');
  });
});

describe('fetchInPage', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stream(chunks: number, size: number) {
    let pulled = 0;
    const body = new ReadableStream<Uint8Array>({
      pull: (controller) => {
        if (pulled++ === chunks) controller.close();
        else controller.enqueue(new Uint8Array(size).fill(65));
      },
    });
    return { body, pulled: () => pulled };
  }

  it('answers the bytes in base64, with where the request landed', async () => {
    const { body } = stream(2, 3);
    const response = new Response(body, { headers: { 'Content-Type': 'image/png' } });
    Object.defineProperty(response, 'url', { value: 'https://cdn.example/b.png' });
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(response)),
    );
    expect(await fetchInPage('https://images.example/a.png', 100)).toEqual({
      base64: btoa('AAAAAA'),
      type: 'image/png',
      landed: 'https://cdn.example/b.png',
    });
  });

  it('stops reading past the limit when no length is sent', async () => {
    const { body, pulled } = stream(1000, 10);
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(new Response(body, { headers: { 'Content-Type': 'image/png' } })),
      ),
    );
    expect(await fetchInPage('https://images.example/a.png', 25)).toEqual({ failed: 'too-large' });
    expect(pulled()).toBeLessThan(10);
  });
});

describe('mayFetchInPage', () => {
  it('reaches a local image only from a local page, and the page’s own blob: addresses', () => {
    expect(mayFetchInPage('https://cdn.example/a.png', 'https://news.example/')).toBe(true);
    expect(mayFetchInPage('http://192.168.1.4/a.png', 'https://news.example/')).toBe(false);
    expect(mayFetchInPage('http://192.168.1.4/a.png', 'http://192.168.1.4/')).toBe(true);
    expect(mayFetchInPage('blob:https://news.example/1', 'https://news.example/')).toBe(true);
    expect(mayFetchInPage('file:///etc/a.png', 'https://news.example/')).toBe(false);
  });
});

describe('isLocalHost', () => {
  it.each([
    'images.example',
    '8.8.8.8',
    '172.32.0.1',
    '100.128.0.1',
    '[2001:db8::1]',
    'localhost.example',
  ])('leaves %s to the internet', (host) => {
    expect(isLocalHost(host)).toBe(false);
  });
});
