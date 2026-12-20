/** No cookies and no referrer: the site learns nothing about the owner or the page they were on. */
const NO_CREDENTIALS: RequestInit = {
  credentials: 'omit',
  referrerPolicy: 'no-referrer',
  cache: 'no-store',
};

/**
 * The one request the extension makes outside the owner's Marfa: for a resource the page itself names, such as
 * its preview image or an image the owner saves, at the owner's action.
 */
export function fetchPageResource(address: string): Promise<Response> {
  const url = URL.canParse(address) ? new URL(address) : null;
  if (url?.protocol !== 'http:' && url?.protocol !== 'https:') {
    return Promise.reject(new TypeError(`${address} is not a web address`));
  }
  return globalThis.fetch(url, NO_CREDENTIALS);
}
