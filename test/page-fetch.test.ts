import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchPageResource } from '../lib/page-fetch';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fetchPageResource', () => {
  it('asks without cookies or a referrer', async () => {
    const fetch = vi.fn(() => Promise.resolve(new Response('image')));
    vi.stubGlobal('fetch', fetch);
    await fetchPageResource('https://images.example/a.png');
    expect(fetch).toHaveBeenCalledWith(new URL('https://images.example/a.png'), {
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
    });
  });

  it.each(['javascript:alert(1)', 'file:///etc/hosts', 'chrome://settings', 'nonsense'])(
    'refuses %s',
    async (address) => {
      const fetch = vi.fn();
      vi.stubGlobal('fetch', fetch);
      await expect(fetchPageResource(address)).rejects.toThrow(TypeError);
      expect(fetch).not.toHaveBeenCalled();
    },
  );
});
