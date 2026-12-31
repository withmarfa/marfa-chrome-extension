import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProblemError } from '../lib/problems';
import { FIRST_SCOPES } from '../lib/scopes';
import { Session, SignedOutError, type Begin, type SessionDeps, type Status } from '../lib/session';
import { fakeFetch, json, MARFA, MemoryArea, metadata } from './fakes';

const MOVED = 'https://new.example.com';
const REDIRECT = 'https://mkcmhkdbkmdahgcomfagibpelcbfande.chromiumapp.org/';
const HOUR = 3_600_000;

/** A Marfa that rotates refresh tokens and ends the chain when one is used twice, as the contract says. */
class FakeMarfa {
  signInAddress = MARFA;
  clients = 0;
  refreshes = 0;
  live = new Set<string>();
  spent = new Set<string>();
  revoked = false;
  revokedAccess = false;
  forgotten = new Set<string>();
  profileStatus = 200;
  tokenAnswer: (() => Response) | null = null;
  /** The newest refresh token. The client remembers each one it spent, so no two tests share one. */
  refreshToken = '';
  private serial = 0;
  readonly requests: string[] = [];

  handle = async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    this.requests.push(`${request.method} ${url.href}`);
    if (url.pathname === '/.well-known/oauth-authorization-server') {
      return json(metadata(this.signInAddress));
    }
    if (url.pathname === '/oauth/register') {
      this.clients++;
      return json({ client_id: `client-${String(this.clients)}` }, 201);
    }
    if (url.pathname === '/oauth/token')
      return this.token(new URLSearchParams(await request.text()));
    if (url.pathname === '/oauth/revoke')
      return this.revoke(new URLSearchParams(await request.text()));
    if (url.pathname === '/profile') {
      const bearer = request.headers.get('Authorization')?.replace('Bearer ', '') ?? '';
      if (this.profileStatus !== 200 || !this.live.has(bearer)) {
        return json({ error: { code: 'unauthorized' } }, 401);
      }
      return json({ username: 'mira' });
    }
    return new Response('Not found', { status: 404 });
  };

  private unknownClient(form: URLSearchParams): Response | null {
    return this.forgotten.has(form.get('client_id') ?? '')
      ? json({ error: 'invalid_client', error_description: 'No client has this client_id.' }, 401)
      : null;
  }

  /** Ends the grant for a refresh token, only that token for an access token, and nothing for anything else. */
  private revoke(form: URLSearchParams): Response {
    const unknown = this.unknownClient(form);
    if (unknown) return unknown;
    const token = form.get('token') ?? '';
    if (this.live.has(token) && token.startsWith('refresh_')) {
      this.revoked = true;
      this.live.clear();
    } else if (this.live.has(token)) {
      this.revokedAccess = true;
      this.live.delete(token);
    }
    return json({});
  }

  private token(form: URLSearchParams): Response {
    if (this.tokenAnswer) return this.tokenAnswer();
    const unknown = this.unknownClient(form);
    if (unknown) return unknown;
    if (form.get('grant_type') === 'refresh_token') {
      this.refreshes++;
      const sent = form.get('refresh_token') ?? '';
      if (this.spent.has(sent) || !this.live.has(sent)) {
        this.live.clear();
        return json({ error: 'invalid_grant' }, 400);
      }
      this.spent.add(sent);
      this.live.delete(sent);
    }
    this.serial++;
    const access = `marfa_at_${String(this.serial)}`;
    this.refreshToken = `refresh_${crypto.randomUUID()}`;
    for (const old of [...this.live].filter((token) => token.startsWith('marfa_at_'))) {
      this.live.delete(old);
    }
    this.live.add(access);
    this.live.add(this.refreshToken);
    return json({
      access_token: access,
      refresh_token: this.refreshToken,
      expires_in: 3600,
      scope: form.get('code')?.replace(/^for /, '') ?? FIRST_SCOPES.join(' '),
    });
  }
}

let marfa: FakeMarfa;
let local: MemoryArea;
let givenBack: string[];

function deps(overrides: Partial<SessionDeps> = {}): SessionDeps {
  return {
    fetch: fakeFetch(marfa.handle).fetch,
    local,
    pending: new MemoryArea(),
    locks: navigator.locks,
    redirectUri: REDIRECT,
    allSites: () => Promise.resolve(false),
    removeAccess: (origin) => {
      givenBack.push(origin);
      return Promise.resolve();
    },
    ...overrides,
  };
}

const unanswered = () =>
  deps({
    fetch: () => Promise.reject(new TypeError('Failed to fetch')),
  });

/** Plays Marfa's approval page: it sends the browser back with a code for the state and scope it was given. */
function approved(url: string): string {
  const asked = new URL(url).searchParams;
  const code = `for ${asked.get('scope') ?? ''}`;
  const iss = new URL(url).origin;
  return `${REDIRECT}?${new URLSearchParams({ code, state: asked.get('state') ?? '', iss }).toString()}`;
}

/** Starts an approval, and answers the address of Marfa's page it opens. */
async function opened(session: Session, request: Begin): Promise<URL> {
  const began = await session.begin(request);
  if (!('url' in began)) throw new Error('No approval was started.');
  return new URL(began.url);
}

async function connected(session = new Session(deps())): Promise<Session> {
  const page = await opened(session, { purpose: 'connect', origin: MARFA });
  await session.finish(approved(page.href));
  return session;
}

async function expire(): Promise<void> {
  const { tokens } = (await local.get('tokens')) as { tokens: object };
  await local.set({ tokens: { ...tokens, expires_at: 0 } });
}

beforeEach(() => {
  vi.useFakeTimers({ now: 1_800_000_000_000, toFake: ['Date'] });
  marfa = new FakeMarfa();
  local = new MemoryArea();
  givenBack = [];
});

afterEach(() => {
  vi.useRealTimers();
});

describe('connecting', () => {
  it('registers, approves and keeps the tokens, then reads who is signed in', async () => {
    const session = await connected();
    expect(await session.status()).toEqual({
      state: 'connected',
      origin: MARFA,
      username: 'mira',
      scope: FIRST_SCOPES.join(' '),
    });
    expect(local.items.get('tokens')).toMatchObject({
      refresh_token: marfa.refreshToken,
      expires_at: Date.now() + HOUR,
    });
    expect(local.items.get('lastAddress')).toBe(MARFA);
  });

  it('asks for the address the Marfa signs in at first when that is another one', async () => {
    marfa.signInAddress = MOVED;
    const session = new Session(deps());
    expect(await session.begin({ purpose: 'connect', origin: MARFA })).toEqual({
      needsAccess: MOVED,
    });
    expect(marfa.requests).toHaveLength(1);
  });

  it('asks for the https address when the http one redirects', async () => {
    const plain = MARFA.replace('https:', 'http:');
    const redirect = new Response(null, { status: 301, headers: { Location: `${MARFA}/` } });
    const session = new Session(deps({ fetch: () => Promise.resolve(redirect) }));
    expect(await session.begin({ purpose: 'connect', origin: plain })).toEqual({
      needsAccess: MARFA,
    });
  });

  it('keeps a Marfa that serves plain http', async () => {
    const lan = 'http://192.168.1.20:8080';
    marfa.signInAddress = lan;
    const page = await opened(new Session(deps()), { purpose: 'connect', origin: lan });
    expect(page.origin).toBe(lan);
  });

  it('finishes in a worker Chrome started again, forgetting the approval before the code is sent', async () => {
    const pending = new MemoryArea();
    let kept: number | null = null;
    const fetch = fakeFetch((request) => {
      if (request.url.endsWith('/oauth/token')) kept = pending.items.size;
      return marfa.handle(request);
    }).fetch;
    const page = await opened(new Session(deps({ pending, fetch })), {
      purpose: 'connect',
      origin: MARFA,
    });
    const status = await new Session(deps({ pending, fetch })).finish(approved(page.href));
    expect(status.state).toBe('connected');
    expect(kept).toBe(0);
  });

  it('reads a connection stored in another shape as none, keeping its address', async () => {
    await local.set({
      connection: {
        status: 'connected',
        discovery: { issuer: MARFA, tokenEndpoint: `${MARFA}/oauth/token` },
        clientId: 'client-0',
        username: 'mira',
        scope: FIRST_SCOPES.join(' '),
      },
      tokens: { accessToken: 'marfa_at_0', refreshToken: 'refresh_0', expiresAt: Infinity },
      lastAddress: MARFA,
    });
    const session = new Session(deps());
    expect(await session.status()).toEqual({ state: 'none', lastAddress: MARFA });
    await expect(session.accessToken()).rejects.toEqual(new SignedOutError(false));
    await connected(session);
    expect((await session.accessToken()).token).toBe('marfa_at_1');
  });

  it('refuses a redirect from an https address', async () => {
    const session = new Session(
      deps({
        fetch: fakeFetch(
          () =>
            new Response(null, {
              status: 302,
              headers: { Location: 'https://elsewhere.example/' },
            }),
        ).fetch,
      }),
    );
    await expect(session.begin({ purpose: 'connect', origin: MARFA })).rejects.toEqual(
      new ProblemError({ kind: 'not-marfa', origin: MARFA }),
    );
  });

  it('names a closed approval window, and keeps no connection', async () => {
    const session = new Session(deps());
    await session.begin({ purpose: 'connect', origin: MARFA });
    await expect(session.finish(null)).rejects.toEqual(new ProblemError({ kind: 'canceled' }));
    expect((await session.status()).state).toBe('none');
  });

  it('names a denial', async () => {
    const session = new Session(deps());
    const page = await opened(session, { purpose: 'connect', origin: MARFA });
    const state = page.searchParams.get('state') ?? '';
    const answer = new URLSearchParams({ error: 'access_denied', state, iss: MARFA });
    await expect(session.finish(`${REDIRECT}?${answer.toString()}`)).rejects.toEqual(
      new ProblemError({ kind: 'denied' }),
    );
  });

  it('refuses an answer for an approval it did not start', async () => {
    const session = new Session(deps());
    await expect(session.finish(`${REDIRECT}?code=c&state=s&iss=${MARFA}`)).rejects.toEqual(
      new ProblemError({ kind: 'canceled' }),
    );
  });
});

describe('the access token', () => {
  it('is used as it is while it is fresh', async () => {
    const session = await connected();
    vi.setSystemTime(Date.now() + HOUR - 120_000);
    expect((await session.accessToken()).token).toBe('marfa_at_1');
    expect(marfa.refreshes).toBe(0);
  });

  it('is refreshed in the last minute, and the new pair is saved', async () => {
    const session = await connected();
    vi.setSystemTime(Date.now() + HOUR - 30_000);
    expect((await session.accessToken()).token).toBe('marfa_at_2');
    expect(local.items.get('tokens')).toMatchObject({ refresh_token: marfa.refreshToken });
  });

  it('is refreshed once for many callers in several contexts at the same time', async () => {
    const pages = [await connected()];
    for (let copy = 0; copy < 3; copy++) {
      // A context loads its own copy of the client, which shares a refresh only within that copy.
      vi.resetModules();
      const { Session } = await import('../lib/session');
      pages.push(new Session(deps()));
    }
    await expire();
    const tokens = await Promise.all(
      pages.flatMap((page) => [page.accessToken(), page.accessToken()]),
    );
    expect(marfa.refreshes).toBe(1);
    expect(new Set(tokens.map(({ token }) => token))).toEqual(new Set(['marfa_at_2']));
    expect((await pages[3]?.status())?.state).toBe('connected');
  });

  it('lapses when Marfa refuses the refresh, keeping the address', async () => {
    const session = await connected();
    await expire();
    marfa.live.clear();
    await expect(session.accessToken()).rejects.toEqual(new SignedOutError(true));
    expect(await session.status()).toMatchObject({ state: 'lapsed', origin: MARFA });
    expect(local.items.has('tokens')).toBe(false);
    await expect(session.accessToken()).rejects.toEqual(new SignedOutError(true));
    expect(marfa.refreshes).toBe(1);
  });

  it('keeps the tokens when Marfa does not answer, and refreshes with them later', async () => {
    const session = await connected();
    await expire();
    await expect(new Session(unanswered()).accessToken()).rejects.toEqual(
      new ProblemError({ kind: 'unreachable', origin: MARFA }),
    );
    expect((await session.status()).state).toBe('connected');
    expect((await session.accessToken()).token).toBe('marfa_at_2');
  });

  it('lapses when Marfa no longer knows the client', async () => {
    const session = await connected();
    await expire();
    marfa.forgotten.add('client-1');
    await expect(session.accessToken()).rejects.toEqual(new SignedOutError(true));
    expect((await session.status()).state).toBe('lapsed');
  });

  it.each([
    ['a server error', () => json({ error: 'server_error' }, 503)],
    ['a proxy that wants a sign-in', () => new Response('Proxy sign-in', { status: 407 })],
    ['a service in front of Marfa that slows it', () => new Response('Slow down', { status: 429 })],
    [
      'a service in front of Marfa that blocks it',
      () =>
        new Response('<h1>Forbidden</h1>', {
          status: 403,
          headers: { 'Content-Type': 'text/html' },
        }),
    ],
    [
      'a captive portal',
      () =>
        new Response('<h1>Sign in to the Wi-Fi</h1>', { headers: { 'Content-Type': 'text/html' } }),
    ],
    [
      'an invalid_grant that is not from Marfa',
      () =>
        new Response(JSON.stringify({ error: 'invalid_grant' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        }),
    ],
    ['another refusal from Marfa', () => json({ error: 'invalid_request' }, 400)],
  ])('keeps the tokens when the answer is %s', async (_name, answer) => {
    const session = await connected();
    await expire();
    marfa.tokenAnswer = answer;
    await expect(session.accessToken()).rejects.toEqual(
      new ProblemError({ kind: 'unreachable', origin: MARFA }),
    );
    expect((await session.status()).state).toBe('connected');
    expect(local.items.get('tokens')).toMatchObject({ refresh_token: marfa.refreshToken });
  });

  it('is refused with no connection', async () => {
    await expect(new Session(deps()).accessToken()).rejects.toEqual(new SignedOutError(false));
  });
});

describe('requests to Marfa', () => {
  it('refresh once and try again when Marfa refuses a token believed fresh', async () => {
    const session = await connected();
    marfa.live.delete('marfa_at_1');
    const { data } = await session.withMarfa((client) => client.GET('/profile'));
    expect(data?.username).toBe('mira');
    expect(marfa.refreshes).toBe(1);
  });

  it('lapse when the owner has disconnected the app in Marfa', async () => {
    const session = await connected();
    marfa.live.clear();
    await expect(session.withMarfa((client) => client.GET('/profile'))).rejects.toEqual(
      new SignedOutError(true),
    );
    expect((await session.status()).state).toBe('lapsed');
  });
});

describe('a second refusal after a refresh', () => {
  it('lapses the sign-in when Marfa refuses the new token too', async () => {
    const session = await connected();
    marfa.profileStatus = 401;
    await expect(session.withMarfa((client) => client.GET('/profile'))).rejects.toEqual(
      new SignedOutError(true),
    );
    expect(marfa.refreshes).toBe(1);
    expect((await session.status()).state).toBe('lapsed');
    expect(local.items.has('tokens')).toBe(false);
  });

  it('keeps the sign-in when the second 401 isn’t Marfa’s', async () => {
    const session = await connected();
    marfa.live.delete('marfa_at_1');
    const proxy = deps({
      fetch: fakeFetch((request) =>
        new URL(request.url).pathname === '/profile'
          ? new Response('Sign in to the network', { status: 401 })
          : marfa.handle(request),
      ).fetch,
    });
    const answer = await new Session(proxy).withMarfa((client) => client.GET('/profile'));
    expect(answer.response.status).toBe(401);
    expect((await session.status()).state).toBe('connected');
  });
});

describe('signing in again and asking for more', () => {
  it('signs in again with the same client, asking for what was granted', async () => {
    const session = await connected();
    await expire();
    marfa.live.clear();
    await session.accessToken().catch(() => undefined);
    const page = await opened(session, { purpose: 'again' });
    expect(page.searchParams.get('client_id')).toBe('client-1');
    await session.finish(approved(page.href));
    expect((await session.status()).state).toBe('connected');
    expect(marfa.clients).toBe(1);
    expect(givenBack).toEqual([]);
  });

  it.each([{ purpose: 'again' }, { purpose: 'more', types: [] }] satisfies Begin[])(
    'registers a new client only once Marfa says it no longer knows the old one: %o',
    async (request) => {
      const session = await connected();
      const blocked = deps({
        fetch: fakeFetch((request) =>
          request.url.endsWith('/oauth/revoke')
            ? new Response('{"error":"invalid_client"}', { status: 401 })
            : marfa.handle(request),
        ).fetch,
      });
      await expect(new Session(blocked).begin(request)).rejects.toEqual(
        new ProblemError({ kind: 'unreachable', origin: MARFA }),
      );
      expect(marfa.clients).toBe(1);
      marfa.forgotten.add('client-1');
      const page = await opened(session, request);
      expect(page.searchParams.get('client_id')).toBe('client-2');
    },
  );

  it('asks for one more type with the same client and keeps what was granted', async () => {
    const session = await connected();
    const page = await opened(session, { purpose: 'more', types: ['user.reading'] });
    const asked = page.searchParams;
    expect(asked.get('client_id')).toBe('client-1');
    expect(asked.get('scope')?.split(' ')).toEqual([...FIRST_SCOPES, 'user.reading:write']);
    await session.finish(approved(page.href));
    expect(await session.status()).toMatchObject({
      username: 'mira',
      scope: expect.stringContaining('user.reading:write') as string,
    });
  });

  it('keeps the connection as it was when asking for more is canceled', async () => {
    const session = await connected();
    await session.begin({ purpose: 'more', types: ['user.reading'] });
    await expect(session.finish(null)).rejects.toEqual(new ProblemError({ kind: 'canceled' }));
    expect(await session.status()).toMatchObject({
      state: 'connected',
      scope: FIRST_SCOPES.join(' '),
    });
    expect((await session.accessToken()).token).toBe('marfa_at_1');
  });
});

describe.each([
  { purpose: 'again' },
  { purpose: 'more', types: ['user.reading'] },
] satisfies Begin[])(
  'a Marfa that signs in at another address since it was connected: %o',
  (request) => {
    let session: Session;
    let before: Map<string, unknown>;

    beforeEach(async () => {
      session = await connected();
      before = structuredClone(local.items);
      marfa.signInAddress = MOVED;
      marfa.requests.length = 0;
    });

    it('is asked nothing at the new address until the owner allows it', async () => {
      expect(await session.begin(request)).toEqual({ needsAccess: MOVED });
      expect(marfa.requests).toEqual([`GET ${MARFA}/.well-known/oauth-authorization-server`]);
      expect(local.items).toEqual(before);
    });

    it('signs in there with the client it knows, and gives back the old address’s access', async () => {
      const page = await opened(session, { ...request, origin: MOVED });
      expect(page.origin).toBe(MOVED);
      expect(page.searchParams.get('client_id')).toBe('client-1');
      expect(givenBack).toEqual([]);
      expect(await session.finish(approved(page.href))).toMatchObject({
        state: 'connected',
        origin: MOVED,
        username: 'mira',
      });
      expect(
        marfa.requests.filter((sent) => !new URL(sent.split(' ')[1]!).href.startsWith(`${MOVED}/`)),
      ).toEqual([]);
      expect(givenBack).toEqual([MARFA]);
    });

    it('gets a request the old address refuses meanwhile, and the old one no new token', async () => {
      const page = await opened(session, { ...request, origin: MOVED });
      let finished: Promise<Status> | undefined;
      const underWay = deps({
        fetch: async (input, init) => {
          const sent = new Request(input, init);
          if (new URL(sent.url).origin === MOVED) return marfa.handle(sent);
          await (finished ??= session.finish(approved(page.href)));
          return json({ error: { code: 'unauthorized' } }, 401);
        },
      });
      const { data } = await new Session(underWay).withMarfa((client) => client.GET('/profile'));
      expect(data).toEqual({ username: 'mira' });
      expect(await session.status()).toMatchObject({ state: 'connected', origin: MOVED });
    });

    it('keeps the old address’s access while all sites are allowed', async () => {
      const everywhere = new Session(deps({ allSites: () => Promise.resolve(true) }));
      const page = await opened(everywhere, { ...request, origin: MOVED });
      await everywhere.finish(approved(page.href));
      expect(givenBack).toEqual([]);
    });

    it('leaves the connection as it was when the window is closed or an address doesn’t answer', async () => {
      await opened(session, { ...request, origin: MOVED });
      await expect(session.finish(null)).rejects.toEqual(new ProblemError({ kind: 'canceled' }));
      for (const [asked, origin] of [
        [request, MARFA],
        [{ ...request, origin: MOVED }, MOVED],
      ] as const) {
        await expect(new Session(unanswered()).begin(asked)).rejects.toEqual(
          new ProblemError({ kind: 'unreachable', origin }),
        );
      }
      expect(local.items).toEqual(before);
      expect(givenBack).toEqual([]);
    });
  },
);

describe('disconnecting', () => {
  it('revokes at Marfa and forgets the tokens, keeping the address to connect again', async () => {
    const session = await connected();
    expect(await session.disconnect()).toBe(true);
    expect(marfa.revoked).toBe(true);
    expect(await session.status()).toEqual({ state: 'none', lastAddress: MARFA });
    expect(local.items.has('tokens')).toBe(false);
  });

  it('does not count Disconnect as confirmed without a refresh token to revoke', async () => {
    const session = await connected();
    const { tokens } = (await local.get('tokens')) as { tokens: object };
    await local.set({ tokens: { ...tokens, refresh_token: undefined } });
    expect(await session.disconnect()).toBe(false);
    expect(marfa.revokedAccess).toBe(true);
    expect((await session.status()).state).toBe('none');
  });

  it('changes the address: revokes at the old one, then forgets the tokens and the address', async () => {
    const session = await connected();
    const sent = marfa.requests.length;
    expect(await session.disconnect({ forgetAddress: true })).toBe(true);
    expect(marfa.requests.slice(sent)).toEqual([`POST ${MARFA}/oauth/revoke`]);
    expect(await session.status()).toEqual({ state: 'none', lastAddress: null });
    expect(local.items.size).toBe(0);
  });

  it('changes the address even when the old one cannot be reached', async () => {
    await connected();
    const moved = new Session(unanswered());
    expect(await moved.disconnect({ forgetAddress: true })).toBe(false);
    expect(await moved.status()).toEqual({ state: 'none', lastAddress: null });
  });

  it.each([
    ['Marfa cannot be reached', unanswered],
    [
      'something else answers for Marfa',
      () => deps({ fetch: () => Promise.resolve(new Response('Sign in to the Wi-Fi')) }),
    ],
  ])('forgets the tokens even when %s, and says so', async (_name, away) => {
    await connected();
    const session = new Session(away());
    expect(await session.disconnect()).toBe(false);
    expect(local.items.has('tokens')).toBe(false);
    expect((await session.status()).state).toBe('none');
  });

  it('waits for a refresh under way, and ends the approval with its new token', async () => {
    const session = await connected();
    await expire();
    let disconnecting: Promise<boolean> | undefined;
    const fetch = fakeFetch((request) => {
      if (request.url.endsWith('/oauth/token')) disconnecting = session.disconnect();
      return marfa.handle(request);
    }).fetch;
    expect((await new Session(deps({ fetch })).accessToken()).token).toBe('marfa_at_2');
    expect(await disconnecting).toBe(true);
    expect(marfa.revoked).toBe(true);
    expect(local.items.has('tokens')).toBe(false);
  });
});
