import { ProblemError } from './problems';

export const MOST_IMAGE_BYTES = 50 * 1024 * 1024;

/**
 * What the fetch inside the page answers: the bytes in base64, which crosses Chrome's messaging, with the address
 * the request landed on after any redirect, or why not.
 */
export type InPageAnswer =
  { base64: string; type: string; landed: string } | { failed: 'unavailable' | 'too-large' };

export interface ImageDeps {
  /** `fetchPageResource`, from the worker. */
  fetch: (address: string) => Promise<Response>;
  /** The same request made inside the page, which reaches what the page itself can. */
  inPage: (address: string) => Promise<InPageAnswer>;
  /** `mayFetchInPage` for the tab: never an address on this computer or the local network from a public page. */
  mayReach: (address: string) => Promise<boolean>;
  /** Whether the extension may reach the image's site from the worker. */
  hasAccess: (address: string) => Promise<boolean>;
}

const tooLarge = () => new ProblemError({ kind: 'image-too-large' });
const notImage = () => new ProblemError({ kind: 'not-image' });
const unreachable = () => new ProblemError({ kind: 'no-image', needsAccess: false });

/** Reads a body, counting its bytes, and stops reading past `most`, sent `Content-Length` or not. */
async function readUpTo(response: Response, most: number): Promise<Blob | null> {
  const reader = response.body?.getReader();
  if (reader === undefined) return new Blob([]);
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return new Blob(chunks);
    size += value.byteLength;
    if (size > most) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
}

/**
 * Any `image/` type but SVG: an SVG is a document that can carry scripts, which Marfa would then serve from the
 * owner's own address.
 */
function imageType(header: string | null): string | null {
  const type = (header ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  return type.startsWith('image/') && type !== 'image/svg+xml' ? type : null;
}

function checked(blob: Blob, type: string | null): Blob {
  const image = imageType(type);
  if (image === null) throw notImage();
  if (blob.size > MOST_IMAGE_BYTES) throw tooLarge();
  return blob.type === image ? blob : new Blob([blob], { type: image });
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(text), (character) => character.charCodeAt(0));
}

function percentDecoded(text: string): Uint8Array<ArrayBuffer> {
  const bytes: number[] = [];
  const encoder = new TextEncoder();
  for (let at = 0; at < text.length; at++) {
    const hex = text.slice(at + 1, at + 3);
    if (text[at] === '%' && /^[0-9a-f]{2}$/i.test(hex)) {
      bytes.push(parseInt(hex, 16));
      at += 2;
    } else {
      bytes.push(...encoder.encode(text[at]));
    }
  }
  return new Uint8Array(bytes);
}

function fromDataAddress(address: string): Blob {
  const comma = address.indexOf(',');
  if (comma < 0) throw notImage();
  const head = address.slice('data:'.length, comma).split(';');
  const data = address.slice(comma + 1);
  const type = head[0]?.trim() ?? '';
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes =
      head.at(-1)?.toLowerCase() === 'base64'
        ? fromBase64(decodeURIComponent(data))
        : percentDecoded(data);
  } catch {
    throw notImage();
  }
  return checked(new Blob([bytes]), type);
}

async function fromWorker(address: string, deps: ImageDeps): Promise<Blob | null> {
  let response: Response;
  try {
    response = await deps.fetch(address);
  } catch {
    return null;
  }
  if (!response.ok) {
    void response.body?.cancel();
    return null;
  }
  const type = response.headers.get('Content-Type');
  const length = Number(response.headers.get('Content-Length'));
  const image = imageType(type);
  if (image === null || length > MOST_IMAGE_BYTES) {
    void response.body?.cancel();
    throw image === null ? notImage() : tooLarge();
  }
  let blob: Blob | null;
  try {
    blob = await readUpTo(response, MOST_IMAGE_BYTES);
  } catch {
    return null;
  }
  if (blob === null) throw tooLarge();
  return checked(blob, type);
}

/**
 * An image's bytes, by the first way that works: a `data:` address decoded here, then the worker's own request,
 * then the same request inside the page, which reaches a `blob:` address and a site that allows the page but not
 * the extension.
 */
export async function imageBytes(address: string, deps: ImageDeps): Promise<Blob> {
  const scheme = URL.canParse(address) ? new URL(address).protocol : '';
  if (scheme === 'data:') return fromDataAddress(address);
  const web = scheme === 'http:' || scheme === 'https:';
  if (!web && scheme !== 'blob:') throw unreachable();
  if (!(await deps.mayReach(address))) throw unreachable();
  if (web) {
    const blob = await fromWorker(address, deps);
    if (blob !== null) return blob;
  }
  const answer = await deps.inPage(address).catch((): InPageAnswer => ({ failed: 'unavailable' }));
  if ('base64' in answer) {
    if (!(await deps.mayReach(answer.landed))) throw unreachable();
    return checked(new Blob([fromBase64(answer.base64)]), answer.type);
  }
  if (answer.failed === 'too-large') throw tooLarge();
  const needsAccess = web && !(await deps.hasAccess(address));
  throw new ProblemError({ kind: 'no-image', needsAccess });
}
