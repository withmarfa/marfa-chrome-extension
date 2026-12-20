import type { InPageAnswer } from './image';

/** How long an image request, its body included, may take, well inside the five minutes Chrome gives a request. */
const MOST_WAIT_MS = 120_000;

function ipv4(host: string): number[] | null {
  const parts = host.split('.');
  if (parts.length !== 4 || !parts.every((part) => /^\d{1,3}$/.test(part))) return null;
  const bytes = parts.map(Number);
  return bytes.every((byte) => byte <= 255) ? bytes : null;
}

function privateIpv4([a = 0, b = 0]: number[]): boolean {
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

/** IPv6 as eight numbers, from the compressed form the URL parser writes. */
function ipv6(host: string): number[] | null {
  if (!host.startsWith('[') || !host.endsWith(']')) return null;
  const [head = '', tail] = host.slice(1, -1).split('::');
  const groups = (text: string) => (text === '' ? [] : text.split(':').map((g) => parseInt(g, 16)));
  const start = groups(head);
  const end = tail === undefined ? [] : groups(tail);
  return [...start, ...Array<number>(8 - start.length - end.length).fill(0), ...end];
}

function privateIpv6(words: number[]): boolean {
  const [first = 0] = words;
  if (words.every((word, index) => word === (index === 7 ? 1 : 0))) return true;
  if (words.every((word) => word === 0)) return true;
  if ((first & 0xffc0) === 0xfe80 || (first & 0xfe00) === 0xfc00) return true;
  const mapped = words.slice(0, 5).every((word) => word === 0) && words[5] === 0xffff;
  const [high = 0, low = 0] = words.slice(6);
  return mapped && privateIpv4([high >> 8, high & 0xff, low >> 8, low & 0xff]);
}

const LOCAL_SUFFIXES = ['.localhost', '.local', '.home.arpa', '.internal', '.lan'];

/**
 * Whether a host is this computer or the local network: a loopback, link-local, private or shared (`100.64.0.0/10`,
 * which Tailscale uses) address, `localhost`, a name with no dot, or a name under a suffix kept for local networks.
 * Takes the host as `URL` writes it, which has already turned `0x7f.1` and the like into `127.0.0.1`. A public name
 * that resolves to a local address can't be seen from here.
 */
export function isLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (host === 'localhost' || LOCAL_SUFFIXES.some((suffix) => host.endsWith(suffix))) return true;
  const four = ipv4(host);
  if (four !== null) return privateIpv4(four);
  const six = ipv6(host);
  if (six !== null) return privateIpv6(six);
  return !host.includes('.');
}

/** Whether a tab on `tabAddress` may have the extension fetch `address`: never a local one from a public page. */
function mayReach(address: URL, tabAddress: string): boolean {
  const tab = URL.canParse(tabAddress) ? new URL(tabAddress) : null;
  return (tab !== null && isLocalHost(tab.hostname)) || !isLocalHost(address.hostname);
}

/**
 * The one request the extension makes outside the owner's Marfa: for an image the page itself names, such as its
 * preview image, its icon or an image the owner saves, at the owner's action. It reaches this computer or the local network
 * only from a tab that is on it itself, and answers only an image.
 */
export async function fetchPageResource(address: string, tabAddress: string): Promise<Response> {
  const url = URL.canParse(address) ? new URL(address) : null;
  if (url?.protocol !== 'http:' && url?.protocol !== 'https:') {
    throw new TypeError(`${address} is not a web address`);
  }
  if (!mayReach(url, tabAddress)) {
    throw new TypeError(`${address} is on this computer or the local network`);
  }
  // No cookies and no referrer: the site learns nothing about the owner or the page they were on. A redirect is
  // refused rather than followed, because each hop would be requested before its address could be checked.
  const NO_CREDENTIALS: RequestInit = {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(MOST_WAIT_MS),
  };
  const response = await globalThis.fetch(url, NO_CREDENTIALS);
  const type = response.headers.get('content-type')?.trim().toLowerCase() ?? '';
  if (!type.startsWith('image/')) {
    await response.body?.cancel();
    throw new TypeError(`${address} is not an image the page names`);
  }
  return response;
}

/** Whether the worker may run `fetchInPage` for `address` in a tab on `tabAddress`. */
export function mayFetchInPage(address: string, tabAddress: string): boolean {
  const url = URL.canParse(address) ? new URL(address) : null;
  if (url?.protocol === 'blob:') return true;
  return (url?.protocol === 'http:' || url?.protocol === 'https:') && mayReach(url, tabAddress);
}

/**
 * The same request made inside the page with `chrome.scripting.executeScript`, which reaches a `blob:` address and
 * a site that lets the page, but not the extension, read it. It follows a redirect under Chrome's rules for the
 * page and answers where it landed, which the worker checks with `mayFetchInPage` as it did the address. Chrome
 * sends only the function's source, so it holds everything it uses. It answers the bytes in base64, which crosses
 * Chrome's messaging as text.
 */
export async function fetchInPage(address: string, most: number): Promise<InPageAnswer> {
  const NO_CREDENTIALS: RequestInit = {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    signal: AbortSignal.timeout(120_000),
  };
  try {
    const url = new URL(address);
    if (!['http:', 'https:', 'blob:'].includes(url.protocol)) return { failed: 'unavailable' };
    const response = await globalThis.fetch(url, NO_CREDENTIALS);
    if (!response.ok) return { failed: 'unavailable' };
    if (Number(response.headers.get('Content-Length')) > most) {
      await response.body?.cancel();
      return { failed: 'too-large' };
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = response.body?.getReader();
    for (;;) {
      const read = reader === undefined ? { done: true as const } : await reader.read();
      if (read.done) break;
      size += read.value.byteLength;
      if (size > most) {
        await reader?.cancel();
        return { failed: 'too-large' };
      }
      chunks.push(read.value);
    }
    let binary = '';
    for (const chunk of chunks) {
      for (let at = 0; at < chunk.length; at += 0x8000) {
        binary += String.fromCharCode(...chunk.subarray(at, at + 0x8000));
      }
    }
    return {
      base64: btoa(binary),
      type: response.headers.get('Content-Type') ?? '',
      landed: response.url || address,
    };
  } catch {
    return { failed: 'unavailable' };
  }
}
