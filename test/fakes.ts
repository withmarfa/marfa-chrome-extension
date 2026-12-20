import type { Area } from '../lib/session';

export class MemoryArea implements Area {
  readonly items = new Map<string, unknown>();

  get(key: string): Promise<Record<string, unknown>> {
    return Promise.resolve(
      this.items.has(key) ? { [key]: structuredClone(this.items.get(key)) } : {},
    );
  }

  set(items: Record<string, unknown>): Promise<void> {
    for (const [key, value] of Object.entries(items)) this.items.set(key, structuredClone(value));
    return Promise.resolve();
  }

  remove(key: string | string[]): Promise<void> {
    for (const one of Array.isArray(key) ? key : [key]) this.items.delete(one);
    return Promise.resolve();
  }
}

export type Handler = (request: Request) => Response | Promise<Response>;

/** A `fetch` that answers from `handler` and keeps every request it was sent. */
export function fakeFetch(handler: Handler) {
  const sent: Request[] = [];
  const fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    sent.push(request.clone());
    return handler(request);
  };
  return { fetch: fetch, sent };
}

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'X-Marfa-Contract': '0', ...headers },
  });
}

export const MARFA = 'https://marfa.example.com';

export const DISCOVERY = {
  issuer: MARFA,
  authorization_endpoint: `${MARFA}/oauth/authorize`,
  token_endpoint: `${MARFA}/oauth/token`,
  registration_endpoint: `${MARFA}/oauth/register`,
  revocation_endpoint: `${MARFA}/oauth/revoke`,
  response_types_supported: ['code'],
  code_challenge_methods_supported: ['S256'],
};
