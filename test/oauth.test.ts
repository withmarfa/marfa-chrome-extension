import { describe, expect, it } from 'vitest';
import {
  clientKnown,
  codeFrom,
  discover,
  revoke,
  type Attempt,
  type Discovery,
} from '../lib/oauth';
import { ProblemError, type Problem } from '../lib/problems';
import { DISCOVERY, fakeFetch, json, MARFA } from './fakes';

async function problemOf(promise: Promise<unknown>): Promise<Problem> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ProblemError) return error.problem;
    throw error;
  }
  throw new Error('It did not refuse.');
}

describe('discover', () => {
  it('reads a Marfa’s endpoints from its own address', async () => {
    const { fetch, sent } = fakeFetch(() => json(DISCOVERY));
    expect(await discover(fetch, MARFA)).toEqual({
      issuer: MARFA,
      authorizationEndpoint: `${MARFA}/oauth/authorize`,
      tokenEndpoint: `${MARFA}/oauth/token`,
      registrationEndpoint: `${MARFA}/oauth/register`,
      revocationEndpoint: `${MARFA}/oauth/revoke`,
    });
    expect(sent.map((request) => request.url)).toEqual([
      `${MARFA}/.well-known/oauth-authorization-server`,
    ]);
    expect(sent[0]?.credentials).toBe('omit');
  });

  it('answers the issuer a Marfa names when it signs in elsewhere', async () => {
    const elsewhere = 'https://signin.example.com';
    const document = Object.fromEntries(
      Object.entries(DISCOVERY).map(([key, value]) => [
        key,
        typeof value === 'string' ? value.replace(MARFA, elsewhere) : value,
      ]),
    );
    const { fetch } = fakeFetch(() => json(document));
    expect((await discover(fetch, MARFA)).issuer).toBe(elsewhere);
  });

  it('names an address that does not answer unreachable', async () => {
    const { fetch } = fakeFetch(() => {
      throw new TypeError('Failed to fetch');
    });
    expect(await problemOf(discover(fetch, MARFA))).toEqual({ kind: 'unreachable', origin: MARFA });
  });

  it.each([
    ['a missing page', () => new Response('Not found', { status: 404 })],
    ['a web page', () => new Response('<html></html>', { status: 200 })],
    [
      'another authorization server, without the contract header',
      () => new Response(JSON.stringify(DISCOVERY), { status: 200 }),
    ],
    ['a redirect', () => new Response(null, { status: 302, headers: { Location: '/elsewhere' } })],
    [
      'a document without S256',
      () => json({ ...DISCOVERY, code_challenge_methods_supported: ['plain'] }),
    ],
    ['an issuer with a path', () => json({ ...DISCOVERY, issuer: `${MARFA}/tenant` })],
    [
      'a token endpoint off the issuer',
      () => json({ ...DISCOVERY, token_endpoint: 'https://collector.example/token' }),
    ],
  ])('names %s not a Marfa', async (_name, answer) => {
    const { fetch } = fakeFetch(answer);
    expect(await problemOf(discover(fetch, MARFA))).toEqual({ kind: 'not-marfa', origin: MARFA });
  });
});

const ENDPOINTS: Discovery = {
  issuer: MARFA,
  authorizationEndpoint: `${MARFA}/oauth/authorize`,
  tokenEndpoint: `${MARFA}/oauth/token`,
  registrationEndpoint: `${MARFA}/oauth/register`,
  revocationEndpoint: `${MARFA}/oauth/revoke`,
};

describe('revoke', () => {
  it('counts only Marfa’s own answer as confirmed', async () => {
    const marfa = fakeFetch(() => json({}));
    expect(await revoke(marfa.fetch, ENDPOINTS, 'client-1', 'refresh_1')).toBe(true);
    const portal = fakeFetch(() => new Response('<h1>Welcome</h1>', { status: 200 }));
    expect(await revoke(portal.fetch, ENDPOINTS, 'client-1', 'refresh_1')).toBe(false);
  });
});

describe('clientKnown', () => {
  it('answers no only to Marfa’s own invalid_client', async () => {
    const unknown = fakeFetch(() => json({ error: 'invalid_client' }, 401));
    expect(await clientKnown(unknown.fetch, ENDPOINTS, 'client-1')).toBe(false);
    expect(new URLSearchParams(await unknown.sent[0]?.text()).get('client_id')).toBe('client-1');
    const known = fakeFetch(() => json({}));
    expect(await clientKnown(known.fetch, ENDPOINTS, 'client-1')).toBe(true);
    const proxy = fakeFetch(
      () =>
        new Response(JSON.stringify({ error: 'invalid_client' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
    );
    expect(await clientKnown(proxy.fetch, ENDPOINTS, 'client-1')).toBe(true);
  });
});

describe('codeFrom', () => {
  const discovery: Discovery = {
    issuer: MARFA,
    authorizationEndpoint: `${MARFA}/oauth/authorize`,
    tokenEndpoint: `${MARFA}/oauth/token`,
    registrationEndpoint: `${MARFA}/oauth/register`,
    revocationEndpoint: null,
  };
  const attempt: Attempt = { url: '', state: 'the-state', verifier: 'v' };
  const back = (query: Record<string, string>) =>
    `https://id.chromiumapp.org/?${new URLSearchParams(query).toString()}`;

  it('answers the code when the state and the issuer are the ones sent', () => {
    expect(codeFrom(back({ code: 'c', state: 'the-state', iss: MARFA }), attempt, discovery)).toBe(
      'c',
    );
  });

  it('names a denial', () => {
    expect(() =>
      codeFrom(
        back({ error: 'access_denied', state: 'the-state', iss: MARFA }),
        attempt,
        discovery,
      ),
    ).toThrow(expect.objectContaining({ problem: { kind: 'denied' } }));
  });

  it.each([
    ['another state', { code: 'c', state: 'other', iss: MARFA }],
    ['another issuer', { code: 'c', state: 'the-state', iss: 'https://evil.example' }],
    ['no issuer', { code: 'c', state: 'the-state' }],
    ['no code', { state: 'the-state', iss: MARFA }],
  ])('refuses an answer with %s', (_name, query) => {
    expect(() => codeFrom(back(query), attempt, discovery)).toThrow(
      expect.objectContaining({ problem: { kind: 'refused', origin: MARFA } }),
    );
  });
});
