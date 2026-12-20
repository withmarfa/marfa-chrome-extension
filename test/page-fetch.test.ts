import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchPageResource, isLocalHost, mayFetchInPage } from '../lib/page-fetch';

const TAB = 'https://news.example/story';

function image(type = 'image/png', url = '') {
  const response = new Response('image', { headers: { 'content-type': type } });
  Object.defineProperty(response, 'url', { value: url });
  return response;
}

afterEach(() => {
  vi.unstubAllGlobals();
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
