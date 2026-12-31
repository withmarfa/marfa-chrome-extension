import { createClient } from '@withmarfa/client';
import type { LookupMemory } from '../lib/lookup';
import { marfaOver } from '../lib/marfa';
import type { Area } from '../lib/session';
import { unknownTypesIn } from '../lib/types-used';

export class MemoryArea implements Area {
  readonly items = new Map<string, unknown>();

  get(key: string | string[]): Promise<Record<string, unknown>> {
    const held = [key].flat().filter((one) => this.items.has(one));
    return Promise.resolve(
      Object.fromEntries(held.map((one) => [one, structuredClone(this.items.get(one))])),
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

/** The authorization server metadata of a Marfa whose sign-in address is `issuer`. */
export const metadata = (issuer: string) => ({
  issuer,
  authorization_endpoint: `${issuer}/oauth/authorize`,
  token_endpoint: `${issuer}/oauth/token`,
  registration_endpoint: `${issuer}/oauth/register`,
  revocation_endpoint: `${issuer}/oauth/revoke`,
  response_types_supported: ['code'],
  code_challenge_methods_supported: ['S256'],
  scopes_supported: ['offline_access'],
});

/** A `Marfa` that answers from `handler`, through the real client, and keeps every request it was sent. */
export function testMarfa(handler: Handler) {
  const { fetch, sent } = fakeFetch(handler);
  const client = createClient({ baseUrl: MARFA, credential: 'token', fetch });
  return { ...marfaOver(MARFA, (use) => use(client)), sent };
}

/** What the worker remembers about each Marfa between lookups, empty. */
export function lookupMemory(): LookupMemory {
  return { features: new Map(), unknownTypes: unknownTypesIn(new MemoryArea()) };
}

export interface StoredItem {
  id: string;
  type: string;
  version: number;
  state: 'active' | 'archived' | 'trashed';
  tier: string;
  properties: Record<string, unknown>;
  created_at: string;
  trashed_at: string | null;
  restored_at: string | null;
  edges: Record<
    string,
    { data: { type: string; from_id: string; to_id: string }[]; next_cursor: null }
  >;
}

const UNTIL_TRASH = new Set(['active', 'archived']);

function refusal(status: number, code: string, extra: Record<string, unknown> = {}) {
  return json({ error: { code, message: code }, ...extra }, status);
}

/**
 * The part of Marfa's items API highlights use, kept in memory: create with an ID, read, list by type, state and
 * `edge[excerpt-of]`, edit with `version_match: exact`, move to the Bin 20 at a time, and restore. `pageSize` makes
 * Marfa give shorter pages of a listing than asked for, as it may.
 */
export function itemStore({ pageSize = 500 }: { pageSize?: number } = {}) {
  const items = new Map<string, StoredItem>();
  let clock = Date.parse('2026-12-20T18:00:00Z');
  const now = () => new Date((clock += 1000)).toISOString();
  const put = (item: Partial<StoredItem> & { id: string; type: string }): StoredItem => {
    const full: StoredItem = {
      version: 1,
      state: 'active',
      tier: 'library',
      properties: {},
      created_at: now(),
      trashed_at: null,
      restored_at: null,
      edges: {},
      ...item,
    };
    items.set(full.id, full);
    return full;
  };
  const handler: Handler = async (request) => {
    const url = new URL(request.url);
    const path = url.pathname;
    const query = url.searchParams;
    const one = /^\/items\/([^/]+)$/.exec(path)?.[1];
    if (request.method === 'POST' && path === '/items') {
      const body = (await request.json()) as {
        id: string;
        type: string;
        tier: string;
        properties: Record<string, unknown>;
        edges?: Record<string, string[]>;
      };
      const held = items.get(body.id);
      if (held !== undefined) return json({ item: held, acknowledged: true }, 200);
      const edges = Object.fromEntries(
        Object.entries(body.edges ?? {}).map(([type, ids]) => [
          type,
          { data: ids.map((to) => ({ type, from_id: body.id, to_id: to })), next_cursor: null },
        ]),
      );
      const item = put({
        id: body.id,
        type: body.type,
        tier: body.tier,
        properties: body.properties,
        edges,
      });
      return json({ item, metadata: { item_id: item.id, tags: [], extensions: {} } }, 201);
    }
    if (request.method === 'GET' && path === '/items') {
      const states = (query.get('state') ?? 'active').split(',');
      const to = /^edge\[excerpt-of\] eq "(.+)"$/.exec(query.get('filter') ?? '')?.[1];
      const matching = [...items.values()].filter(
        (item) =>
          (query.get('type') === null || item.type === query.get('type')) &&
          (states.includes('any') || states.includes(item.state)) &&
          (to === undefined || item.edges['excerpt-of']?.data[0]?.to_id === to),
      );
      const at = Number(query.get('cursor') ?? '0');
      const end = at + Math.min(pageSize, Number(query.get('limit') ?? '50'));
      return json({
        data: matching.slice(at, end),
        next_cursor: end < matching.length ? String(end) : null,
      });
    }
    if (request.method === 'GET' && one !== undefined) {
      const item = items.get(one);
      const state = query.get('state');
      const readable =
        state === 'any' || (state === null ? UNTIL_TRASH : new Set(state.split(',')));
      if (item === undefined || (readable !== true && !readable.has(item.state))) {
        return refusal(404, 'not_found');
      }
      return json({ item, metadata: { item_id: item.id, tags: [], extensions: {} } });
    }
    if (request.method === 'PATCH' && one !== undefined) {
      const item = items.get(one);
      if (item === undefined || item.state === 'trashed') return refusal(404, 'not_found');
      const body = (await request.json()) as {
        version: number;
        properties?: Record<string, unknown>;
        clear_properties?: string[];
      };
      if (body.version !== item.version) {
        return refusal(409, 'version_conflict', { current: item });
      }
      const cleared = new Set(body.clear_properties);
      item.properties = Object.fromEntries(
        Object.entries({ ...item.properties, ...body.properties }).filter(
          ([field]) => !cleared.has(field),
        ),
      );
      item.version++;
      return json({ item });
    }
    if (request.method === 'POST' && path === '/items/trash-named') {
      const body = (await request.json()) as { items: { id: string }[] };
      if (body.items.length > 20) return refusal(400, 'validation_error');
      const named = body.items.map(({ id }) => items.get(id));
      if (named.some((item) => item === undefined || item.state === 'trashed')) {
        return refusal(404, 'not_found');
      }
      const at = now();
      for (const item of named) {
        if (item === undefined) continue;
        item.state = 'trashed';
        item.trashed_at = at;
      }
      return json({ trashed: body.items.length });
    }
    const restore = /^\/items\/([^/]+)\/restore$/.exec(path)?.[1];
    if (request.method === 'POST' && restore !== undefined) {
      const item = items.get(restore);
      if (item === undefined) return refusal(404, 'not_found');
      if (item.state !== 'trashed') return refusal(400, 'invalid_transition');
      item.state = 'active';
      item.trashed_at = null;
      item.restored_at = now();
      return json({ item });
    }
    return refusal(404, 'not_found');
  };
  return { items, put, handler };
}
