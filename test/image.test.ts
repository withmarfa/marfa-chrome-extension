import { describe, expect, it, vi } from 'vitest';
import { imageBytes, MOST_IMAGE_BYTES, type ImageDeps } from '../lib/image';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_BASE64 = btoa(String.fromCharCode(...PNG));

function deps(change: Partial<ImageDeps> = {}) {
  return {
    fetch: vi.fn(() =>
      Promise.resolve(new Response(PNG, { headers: { 'Content-Type': 'image/png' } })),
    ),
    inPage: vi.fn(() =>
      Promise.resolve({
        base64: PNG_BASE64,
        type: 'image/png',
        landed: 'https://images.example/a.png',
      }),
    ),
    mayReach: vi.fn((address: string) => Promise.resolve(!address.startsWith('http://192.168.'))),
    hasAccess: vi.fn(() => Promise.resolve(true)),
    ...change,
  } satisfies ImageDeps;
}

async function bytesOf(blob: Blob) {
  return new Uint8Array(await blob.arrayBuffer());
}

describe('imageBytes', () => {
  it('decodes a data: image in the worker, asking no one', async () => {
    const using = deps();
    const blob = await imageBytes(`data:image/png;base64,${PNG_BASE64}`, using);
    expect(blob.type).toBe('image/png');
    expect(await bytesOf(blob)).toEqual(PNG);
    expect(using.fetch).not.toHaveBeenCalled();
    expect(using.inPage).not.toHaveBeenCalled();
  });

  it('decodes a data: image written as text', async () => {
    const blob = await imageBytes('data:image/svg+xml,%3Csvg%3E', deps()).catch(
      (error: unknown) => error,
    );
    expect(blob).toMatchObject({ problem: { kind: 'not-image' } });
    const gif = await imageBytes('data:image/gif,GIF89a', deps());
    expect(await gif.text()).toBe('GIF89a');
  });

  it('fetches from the worker first', async () => {
    const using = deps();
    const blob = await imageBytes('https://images.example/a.png', using);
    expect(blob.type).toBe('image/png');
    expect(using.fetch).toHaveBeenCalledWith('https://images.example/a.png');
    expect(using.inPage).not.toHaveBeenCalled();
  });

  it.each([
    ['refuses the worker', () => Promise.reject(new TypeError('Failed to fetch'))],
    [
      'stops sending to the worker part-way',
      () =>
        Promise.resolve(
          new Response(
            new ReadableStream({
              pull: (controller) => {
                controller.error(new DOMException('The operation timed out.', 'TimeoutError'));
              },
            }),
            { headers: { 'Content-Type': 'image/png' } },
          ),
        ),
    ],
    ['answers 403 to the worker', () => Promise.resolve(new Response('no', { status: 403 }))],
  ])('fetches inside the page when the image’s site %s', async (_, fetch) => {
    const using = deps({ fetch: vi.fn(fetch) });
    const blob = await imageBytes('https://images.example/a.png', using);
    expect(await bytesOf(blob)).toEqual(PNG);
    expect(using.inPage).toHaveBeenCalledWith('https://images.example/a.png');
  });

  it('fetches a blob: image only inside the page, which made it', async () => {
    const using = deps();
    await imageBytes('blob:https://example.com/0f1e', using);
    expect(using.fetch).not.toHaveBeenCalled();
    expect(using.inPage).toHaveBeenCalledWith('blob:https://example.com/0f1e');
  });

  it.each([
    [false, true],
    [true, false],
  ])(
    'says it can’t get the image, and whether access is why (access %s)',
    async (access, needsAccess) => {
      const using = deps({
        fetch: vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
        inPage: vi.fn(() => Promise.resolve({ failed: 'unavailable' as const })),
        hasAccess: vi.fn(() => Promise.resolve(access)),
      });
      await expect(imageBytes('https://images.example/a.png', using)).rejects.toMatchObject({
        problem: { kind: 'no-image', needsAccess },
      });
    },
  );

  it.each([
    ['text/html', 'not-image'],
    ['image/svg+xml', 'not-image'],
    ['', 'not-image'],
  ])('refuses an answer of type %s without trying the page', async (type, kind) => {
    const using = deps({
      fetch: vi.fn(() =>
        Promise.resolve(new Response('<html>', { headers: { 'Content-Type': type } })),
      ),
    });
    await expect(imageBytes('https://images.example/a.png', using)).rejects.toMatchObject({
      problem: { kind },
    });
    expect(using.inPage).not.toHaveBeenCalled();
  });

  it('refuses an image larger than 50 MB, by its length before reading it', async () => {
    const body = new ReadableStream({ pull: () => undefined });
    const using = deps({
      fetch: vi.fn(() =>
        Promise.resolve(
          new Response(body, {
            headers: {
              'Content-Type': 'image/png',
              'Content-Length': String(MOST_IMAGE_BYTES + 1),
            },
          }),
        ),
      ),
    });
    await expect(imageBytes('https://images.example/huge.png', using)).rejects.toMatchObject({
      problem: { kind: 'image-too-large' },
    });
  });

  it('refuses a huge image the page fetched', async () => {
    const using = deps({
      fetch: vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
      inPage: vi.fn(() => Promise.resolve({ failed: 'too-large' as const })),
    });
    await expect(imageBytes('https://images.example/huge.png', using)).rejects.toMatchObject({
      problem: { kind: 'image-too-large' },
    });
  });

  it('refuses an address that is not a web, data: or blob: address', async () => {
    const using = deps();
    await expect(imageBytes('chrome://favicon/x', using)).rejects.toMatchObject({
      problem: { kind: 'no-image', needsAccess: false },
    });
    expect(using.fetch).not.toHaveBeenCalled();
  });

  it('counts the bytes as they come and stops past 50 MB when no length is sent', async () => {
    let sent = 0;
    const chunk = new Uint8Array(1024 * 1024);
    const body = new ReadableStream<Uint8Array>({
      pull: (controller) => {
        sent += chunk.byteLength;
        controller.enqueue(chunk);
      },
    });
    const using = deps({
      fetch: vi.fn(() =>
        Promise.resolve(new Response(body, { headers: { 'Content-Type': 'image/png' } })),
      ),
    });
    await expect(imageBytes('https://images.example/endless.png', using)).rejects.toMatchObject({
      problem: { kind: 'image-too-large' },
    });
    expect(sent).toBeLessThan(MOST_IMAGE_BYTES + 3 * chunk.byteLength);
  });

  it('refuses a local image from a public page without advice about access', async () => {
    const using = deps();
    await expect(imageBytes('http://192.168.1.4/a.png', using)).rejects.toMatchObject({
      problem: { kind: 'no-image', needsAccess: false },
    });
    expect(using.fetch).not.toHaveBeenCalled();
    expect(using.inPage).not.toHaveBeenCalled();
  });

  it('keeps nothing the page’s request got from a local address it was sent on to', async () => {
    const using = deps({
      fetch: vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
      inPage: vi.fn(() =>
        Promise.resolve({
          base64: PNG_BASE64,
          type: 'image/png',
          landed: 'http://192.168.1.4/a.png',
        }),
      ),
    });
    await expect(imageBytes('https://images.example/a.png', using)).rejects.toMatchObject({
      problem: { kind: 'no-image', needsAccess: false },
    });
  });
});
