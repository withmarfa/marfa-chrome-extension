import { beforeEach, describe, expect, it } from 'vitest';
import { ProblemError } from '../lib/problems';
import { FIRST_SCOPES } from '../lib/scopes';
import { Session, SignedOutError, type SessionDeps } from '../lib/session';
import { DISCOVERY, fakeFetch, json, MARFA, MemoryArea } from './fakes';

const REDIRECT = 'https://mkcmhkdbkmdahgcomfagibpelcbfande.chromiumapp.org/';
const HOUR = 3_600_000;

/** A Marfa that rotates refresh tokens and ends the chain when one is used twice, as the contract says. */
class FakeMarfa {
  clients = 0;
  refreshes = 0;
  live = new Set<string>();
  spent = new Set<string>();
  revoked = false;
  profileStatus = 200;
  tokenAnswer: (() => Response) | null = null;
  private serial = 0;
  readonly requests: string[] = [];

  handle = async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    this.requests.push(`${request.method} ${url.pathname}`);
    if (url.pathname === '/.well-known/oauth-authorization-server') return json(DISCOVERY);
    if (url.pathname === '/oauth/register') {
      this.clients++;
      return json({ client_id: `client-${String(this.clients)}` }, 201);
    }
    if (url.pathname === '/oauth/token')
      return this.token(new URLSearchParams(await request.text()));
    if (url.pathname === '/oauth/revoke') {
      this.revoked = true;
      this.live.clear();
      return json({});
    }
    if (url.pathname === '/profile') {
      const bearer = request.headers.get('Authorization')?.replace('Bearer ', '') ?? '';
      if (this.profileStatus !== 200 || !this.live.has(bearer)) {
        return json({ error: { code: 'unauthorized' } }, 401);
      }
      return json({ username: 'mira' });
    }
    return new Response('Not found', { status: 404 });
  };

  private token(form: URLSearchParams): Response {
    if (this.tokenAnswer) return this.tokenAnswer();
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
    const refresh = `refresh_${String(this.serial)}`;
    for (const old of [...this.live].filter((token) => token.startsWith('marfa_at_'))) {
      this.live.delete(old);
    }
    this.live.add(access);
    this.live.add(refresh);
    return json({
      access_token: access,
      refresh_token: refresh,
      expires_in: 3600,
      scope: form.get('code')?.replace(/^for /, '') ?? FIRST_SCOPES.join(' '),
    });
  }
}

let marfa: FakeMarfa;
let local: MemoryArea;
let clock: number;

function deps(overrides: Partial<SessionDeps> = {}): SessionDeps {
  return {
    fetch: fakeFetch(marfa.handle).fetch,
    local,
    pending: new MemoryArea(),
    locks: navigator.locks,
    now: () => clock,
    redirectUri: REDIRECT,
    hasAccess: () => Promise.resolve(true),
    ...overrides,
  };
}

/** Plays Marfa's approval page: it sends the browser back with a code for the state and scope it was given. */
function approved(url: string): string {
  const asked = new URL(url).searchParams;
  const code = `for ${asked.get('scope') ?? ''}`;
  return `${REDIRECT}?${new URLSearchParams({ code, state: asked.get('state') ?? '', iss: MARFA }).toString()}`;
}

async function connected(session = new Session(deps())): Promise<Session> {
  const began = await session.begin({ purpose: 'connect', origin: MARFA });
  if (!('url' in began)) throw new Error('No approval was started.');
  await session.finish(approved(began.url));
  return session;
}

async function expire(): Promise<void> {
  const { tokens } = (await local.get('tokens')) as { tokens: { expiresAt: number } };
  await local.set({ tokens: { ...tokens, expiresAt: clock } });
}

beforeEach(() => {
  marfa = new FakeMarfa();
  local = new MemoryArea();
  clock = 1_800_000_000_000;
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
      refreshToken: 'refresh_1',
      expiresAt: clock + HOUR,
    });
    expect(local.items.get('lastAddress')).toBe(MARFA);
  });

  it('asks for the issuer’s address first when the Marfa signs in elsewhere', async () => {
    const elsewhere = 'https://signin.example.com';
    const document = { ...DISCOVERY, issuer: elsewhere };
    for (const key of [
      'authorization_endpoint',
      'token_endpoint',
      'registration_endpoint',
    ] as const) {
      document[key] = DISCOVERY[key].replace(MARFA, elsewhere);
    }
    const session = new Session(
      deps({
        fetch: fakeFetch(() => json(document)).fetch,
        hasAccess: () => Promise.resolve(false),
      }),
    );
    expect(await session.begin({ purpose: 'connect', origin: MARFA })).toEqual({
      needsAccess: elsewhere,
    });
  });

  it('names a closed approval window, and keeps no connection', async () => {
    const session = new Session(deps());
    await session.begin({ purpose: 'connect', origin: MARFA });
    await expect(session.finish(null)).rejects.toEqual(new ProblemError({ kind: 'canceled' }));
    expect((await session.status()).state).toBe('none');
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
    clock += HOUR - 120_000;
    expect(await session.accessToken()).toBe('marfa_at_1');
    expect(marfa.refreshes).toBe(0);
  });

  it('is refreshed in the last minute, and the new pair is saved', async () => {
    const session = await connected();
    clock += HOUR - 30_000;
    expect(await session.accessToken()).toBe('marfa_at_2');
    expect(local.items.get('tokens')).toMatchObject({ refreshToken: 'refresh_2' });
  });

  it('is refreshed once for many callers in several contexts at the same time', async () => {
    const pages = [
      await connected(),
      new Session(deps()),
      new Session(deps()),
      new Session(deps()),
    ];
    await expire();
    const tokens = await Promise.all(
      pages.flatMap((page) => [page.accessToken(), page.accessToken()]),
    );
    expect(marfa.refreshes).toBe(1);
    expect(new Set(tokens)).toEqual(new Set(['marfa_at_2']));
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
    let down = true;
    const fetch = fakeFetch((request) => {
      if (down) throw new TypeError('Failed to fetch');
      return marfa.handle(request);
    }).fetch;
    const session = await connected(new Session(deps()));
    const offline = new Session(deps({ fetch }));
    await expire();
    await expect(offline.accessToken()).rejects.toEqual(
      new ProblemError({ kind: 'unreachable', origin: MARFA }),
    );
    expect((await session.status()).state).toBe('connected');
    down = false;
    expect(await offline.accessToken()).toBe('marfa_at_2');
  });

  it('keeps the tokens when Marfa answers with a server error', async () => {
    const session = await connected();
    await expire();
    marfa.tokenAnswer = () => json({ error: 'server_error' }, 503);
    await expect(session.accessToken()).rejects.toBeInstanceOf(ProblemError);
    expect((await session.status()).state).toBe('connected');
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

describe('signing in again and asking for more', () => {
  it('signs in again with the same client, asking for what was granted', async () => {
    const session = await connected();
    await expire();
    marfa.live.clear();
    await session.accessToken().catch(() => undefined);
    const began = await session.begin({ purpose: 'again' });
    if (!('url' in began)) throw new Error('No approval was started.');
    expect(new URL(began.url).searchParams.get('client_id')).toBe('client-1');
    await session.finish(approved(began.url));
    expect((await session.status()).state).toBe('connected');
    expect(marfa.clients).toBe(1);
  });

  it('forgets the client when the window is closed on signing in again, and registers anew next time', async () => {
    const session = await connected();
    await session.begin({ purpose: 'again' });
    await expect(session.finish(null)).rejects.toBeInstanceOf(ProblemError);
    const began = await session.begin({ purpose: 'again' });
    if (!('url' in began)) throw new Error('No approval was started.');
    expect(new URL(began.url).searchParams.get('client_id')).toBe('client-2');
  });

  it('asks for one more type with the same client and keeps what was granted', async () => {
    const session = await connected();
    const began = await session.begin({ purpose: 'more', types: ['user.reading'] });
    if (!('url' in began)) throw new Error('No approval was started.');
    const asked = new URL(began.url).searchParams;
    expect(asked.get('client_id')).toBe('client-1');
    expect(asked.get('scope')?.split(' ')).toEqual([...FIRST_SCOPES, 'user.reading:write']);
    await session.finish(approved(began.url));
    expect(await session.status()).toMatchObject({
      username: 'mira',
      scope: expect.stringContaining('user.reading:write') as string,
    });
  });

  it('keeps the connection as it was when asking for more is canceled', async () => {
    const session = await connected();
    await session.begin({ purpose: 'more', types: ['user.reading'] });
    await expect(session.finish(null)).rejects.toBeInstanceOf(ProblemError);
    expect(await session.status()).toMatchObject({
      state: 'connected',
      scope: FIRST_SCOPES.join(' '),
    });
    expect(await session.accessToken()).toBe('marfa_at_1');
  });
});

describe('disconnecting', () => {
  it('revokes at Marfa and forgets the tokens, keeping the address to connect again', async () => {
    const session = await connected();
    expect(await session.disconnect()).toBe(true);
    expect(marfa.revoked).toBe(true);
    expect(await session.status()).toEqual({ state: 'none', lastAddress: MARFA });
    expect(local.items.has('tokens')).toBe(false);
  });

  it('forgets the tokens even when Marfa cannot be reached, and says so', async () => {
    await connected();
    const offline = new Session(
      deps({
        fetch: fakeFetch(() => {
          throw new TypeError('Failed to fetch');
        }).fetch,
      }),
    );
    expect(await offline.disconnect()).toBe(false);
    expect((await offline.status()).state).toBe('none');
  });
});
