export type AddressProblem = 'empty' | 'invalid';

export type ParsedAddress = { origin: string; host: string } | { problem: AddressProblem };

const LOOPBACK = /^(localhost|127(\.\d{1,3}){3}|\[::1\])(:\d+)?$/i;

// Checked here because Chrome's URL parser takes a host with spaces in it.
const HOST = /^([a-z0-9-]+(\.[a-z0-9-]+)*\.?|\[[0-9a-f:.]+\])$/i;

/** The origin of the Marfa the owner typed, with https unless they named a scheme or a loopback host. */
export function parseAddress(text: string): ParsedAddress {
  const typed = text.trim();
  if (typed === '') return { problem: 'empty' };
  const authority = typed.split(/[/?#]/, 1)[0] ?? '';
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(typed)
    ? typed
    : `${LOOPBACK.test(authority) ? 'http' : 'https'}://${typed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return { problem: 'invalid' };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { problem: 'invalid' };
  if (url.username !== '' || url.password !== '') return { problem: 'invalid' };
  if (!HOST.test(url.hostname)) return { problem: 'invalid' };
  return { origin: url.origin, host: url.host };
}

/** The address as the owner reads it: the host, with its port, and the scheme only when it is http. */
export function shownAddress(origin: string): string {
  const url = new URL(origin);
  return url.protocol === 'http:' && !LOOPBACK.test(url.host) ? origin : url.host;
}

export function originPattern(origin: string): string {
  return `${origin}/*`;
}

/**
 * The origin whose access to remove once `origin` is done with, or `null` when `kept` needs that access. A pattern
 * without a port matches every port, and Chrome removes every granted pattern it matches along with it.
 */
export function accessToGiveBack(origin: string, kept: string | null): string | null {
  const covers = (other: string) => `${kept ?? ''}:`.startsWith(`${other}:`);
  const { protocol, hostname } = new URL(origin);
  const everyPort = `${protocol}//${hostname}`;
  if (!covers(everyPort)) return everyPort;
  return covers(origin) ? null : origin;
}
