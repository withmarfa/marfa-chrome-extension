import { describe, expect, it, vi } from 'vitest';
import type { ImageDeps } from '../lib/image';
import { MOST_PICTURE_BYTES, pagePicture } from '../lib/picture';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

function deps(answers: Record<string, Response>): ImageDeps {
  return {
    fetch: vi.fn((address: string) => {
      const answer = answers[address];
      return answer ? Promise.resolve(answer) : Promise.reject(new TypeError('failed'));
    }),
    inPage: vi.fn(() => Promise.resolve({ failed: 'unavailable' as const })),
    mayReach: vi.fn(() => Promise.resolve(true)),
    hasAccess: vi.fn(() => Promise.resolve(false)),
  };
}

function image(bytes: Uint8Array<ArrayBuffer>, type = 'image/png'): Response {
  return new Response(bytes, { headers: { 'Content-Type': type } });
}

describe('the page’s picture', () => {
  it('is the preview image, in base64', async () => {
    const picture = await pagePicture(
      { image: 'https://example.com/cover.png', favicon: 'https://example.com/icon.png' },
      deps({ 'https://example.com/cover.png': image(PNG) }),
    );
    expect(picture).toEqual({ base64: btoa(String.fromCharCode(...PNG)), type: 'image/png' });
  });

  it('is the page’s own icon when there is no preview image, or it doesn’t load', async () => {
    const icon = image(PNG, 'image/x-icon');
    expect(
      await pagePicture(
        { image: 'https://example.com/gone.png', favicon: 'https://example.com/icon.ico' },
        deps({ 'https://example.com/icon.ico': icon }),
      ),
    ).toMatchObject({ type: 'image/x-icon' });
  });

  it('is nothing for an SVG, which the popup does not draw', async () => {
    expect(
      await pagePicture(
        { image: 'https://example.com/cover.svg', favicon: null },
        deps({ 'https://example.com/cover.svg': image(PNG, 'image/svg+xml') }),
      ),
    ).toBeNull();
  });

  it('is nothing when it is too large to pass to the popup', async () => {
    const large = new Uint8Array(MOST_PICTURE_BYTES + 1);
    expect(
      await pagePicture(
        { image: 'https://example.com/huge.png', favicon: null },
        deps({ 'https://example.com/huge.png': image(large) }),
      ),
    ).toBeNull();
  });

  it('is nothing when the page names none', async () => {
    const none = deps({});
    expect(await pagePicture({ image: null, favicon: null }, none)).toBeNull();
    expect(none.fetch).not.toHaveBeenCalled();
  });
});
