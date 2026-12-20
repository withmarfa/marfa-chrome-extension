import { createClient, type MarfaClient } from '@withmarfa/client';
import {
  authorizeAttempt,
  clientKnown,
  codeFrom,
  discover,
  fromMarfa,
  exchangeCode,
  marfaRefused,
  RedirectedError,
  refreshTokens,
  register,
  revoke,
  UnansweredError,
  type Attempt,
  type Discovery,
  type Fetch,
  type Tokens,
} from './oauth';
import { ProblemError } from './problems';
import { FIRST_SCOPES, scopeList, scopeWithTypes } from './scopes';

/** One storage area, as `chrome.storage.local` and `chrome.storage.session` offer it. */
export interface Area {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(key: string | string[]): Promise<void>;
}

export interface SessionDeps {
  fetch: Fetch;
  /** `chrome.storage.local`: the connection and its tokens, on this computer only. */
  local: Area;
  /** `chrome.storage.session`: an approval under way, kept while the worker restarts. */
  pending: Area;
  locks: LockManager;
  now: () => number;
  redirectUri: string;
  hasAccess: (origin: string) => Promise<boolean>;
}

export interface Connection {
  status: 'connected' | 'lapsed';
  discovery: Discovery;
  clientId: string;
  username: string | null;
  scope: string;
}

export type Status =
  | { state: 'none'; lastAddress: string | null }
  | ({ state: 'connected' } & Signed)
  | ({ state: 'lapsed' } & Signed);

interface Signed {
  origin: string;
  username: string | null;
  scope: string;
}

export type Begin =
  | { purpose: 'connect'; origin: string }
  | { purpose: 'again' }
  | { purpose: 'more'; types: string[] };

export type Began = { url: string } | { needsAccess: string };

interface Pending {
  purpose: Begin['purpose'];
  discovery: Discovery;
  clientId: string;
  redirectUri: string;
  scope: string;
  attempt: Attempt;
}

/** The connection is gone or its sign-in has lapsed, so no request can be made for the owner. */
export class SignedOutError extends Error {
  constructor(readonly lapsed: boolean) {
    super(lapsed ? 'The sign-in has lapsed.' : 'Not connected.');
    this.name = 'SignedOutError';
  }
}

const CONNECTION = 'connection';
const TOKENS = 'tokens';
const LAST_ADDRESS = 'lastAddress';
const PENDING = 'pending';
const LOCK = 'marfa-tokens';
const EARLY_MS = 60_000;

type WithRefresh = Tokens & { refreshToken: string };

export class Session {
  constructor(private readonly deps: SessionDeps) {}

  async status(): Promise<Status> {
    const connection = await this.connection();
    if (!connection) {
      const stored = await this.deps.local.get(LAST_ADDRESS);
      const lastAddress = stored[LAST_ADDRESS];
      return { state: 'none', lastAddress: typeof lastAddress === 'string' ? lastAddress : null };
    }
    const signed: Signed = {
      origin: connection.discovery.issuer,
      username: connection.username,
      scope: connection.scope,
    };
    return connection.status === 'connected'
      ? { state: 'connected', ...signed }
      : { state: 'lapsed', ...signed };
  }

  /** Starts an approval, and answers the address of Marfa's page to open in `launchWebAuthFlow`. */
  async begin(request: Begin): Promise<Began> {
    const connection = await this.connection();
    let discovery: Discovery;
    let clientId: string | null = null;
    let scope: string;
    if (request.purpose === 'connect') {
      let origin = request.origin;
      try {
        discovery = await discover(this.deps.fetch, origin);
      } catch (error) {
        if (!(error instanceof RedirectedError)) throw error;
        origin = error.secureOrigin;
        if (!(await this.deps.hasAccess(origin))) return { needsAccess: origin };
        discovery = await discover(this.deps.fetch, origin);
      }
      if (discovery.issuer !== origin && !(await this.deps.hasAccess(discovery.issuer))) {
        return { needsAccess: discovery.issuer };
      }
      scope = FIRST_SCOPES.join(' ');
    } else {
      if (!connection) throw new SignedOutError(false);
      if (request.purpose === 'more' && connection.status !== 'connected') {
        throw new SignedOutError(true);
      }
      discovery = connection.discovery;
      clientId = connection.clientId === '' ? null : connection.clientId;
      // Marfa shows an unknown client an error page, not a redirect, so the approval window would never end.
      if (
        clientId !== null &&
        request.purpose === 'again' &&
        !(await clientKnown(this.deps.fetch, discovery, clientId))
      ) {
        clientId = null;
      }
      scope =
        request.purpose === 'again'
          ? scopeList(`${FIRST_SCOPES.join(' ')} ${connection.scope}`).join(' ')
          : scopeWithTypes(connection.scope, request.types);
    }
    if (clientId === null) {
      clientId = await register(this.deps.fetch, discovery, this.deps.redirectUri, scope);
      if (request.purpose !== 'connect') await this.setClient(connection?.clientId ?? '', clientId);
    }
    const attempt = await authorizeAttempt(discovery, clientId, this.deps.redirectUri, scope);
    const pending: Pending = {
      purpose: request.purpose,
      discovery,
      clientId,
      redirectUri: this.deps.redirectUri,
      scope,
      attempt,
    };
    await this.deps.pending.set({ [PENDING]: pending });
    return { url: attempt.url };
  }

  /**
   * Ends the approval with the address Marfa sent the browser to, or `null` when the owner closed the window.
   * A connection that was already there is kept unless the new approval replaces it.
   */
  async finish(answer: string | null): Promise<Status> {
    const stored = await this.deps.pending.get(PENDING);
    await this.deps.pending.remove(PENDING);
    const pending = stored[PENDING] as Pending | undefined;
    if (!pending || answer === null) throw new ProblemError({ kind: 'canceled' });
    const code = codeFrom(answer, pending.attempt, pending.discovery);
    let tokens: Tokens;
    try {
      tokens = await exchangeCode(
        this.deps.fetch,
        pending.discovery,
        pending.clientId,
        pending.redirectUri,
        code,
        pending.attempt.verifier,
        this.deps.now(),
      );
    } catch (error) {
      if (error instanceof UnansweredError) {
        throw new ProblemError({ kind: 'unreachable', origin: pending.discovery.issuer });
      }
      if (marfaRefused(error) === 'client') await this.setClient(pending.clientId, '');
      throw new ProblemError({ kind: 'refused', origin: pending.discovery.issuer });
    }
    await this.deps.locks.request(LOCK, async () => {
      const previous = await this.connection();
      const connection: Connection = {
        status: 'connected',
        discovery: pending.discovery,
        clientId: pending.clientId,
        username: pending.purpose === 'more' ? (previous?.username ?? null) : null,
        scope: tokens.scope,
      };
      await this.deps.local.set({
        [CONNECTION]: connection,
        [TOKENS]: tokens,
        [LAST_ADDRESS]: pending.discovery.issuer,
      });
    });
    if (pending.purpose !== 'more') await this.loadUsername();
    return this.status();
  }

  /**
   * A fresh access token. Callers in every context share one refresh: the lock spans reading, refreshing and
   * saving, because Marfa ends the whole chain when a refresh token is used twice.
   */
  async accessToken(force: { replacing?: string } = {}): Promise<string> {
    const fresh = await this.freshToken(force.replacing);
    if (fresh) return fresh;
    return this.deps.locks.request(LOCK, async () => {
      const again = await this.freshToken(force.replacing);
      if (again) return again;
      const connection = await this.connection();
      const tokens = await this.tokens();
      if (connection?.status !== 'connected' || !tokens) {
        throw new SignedOutError(connection?.status === 'lapsed');
      }
      if (tokens.refreshToken === null) return this.lapse();
      let next: Tokens;
      try {
        next = await refreshTokens(
          this.deps.fetch,
          connection.discovery,
          connection.clientId,
          tokens as WithRefresh,
          this.deps.now(),
        );
      } catch (error) {
        // Sending the same refresh token again is safe here: if Marfa spent it, the tokens that replaced it
        // never arrived, so ending their chain loses nothing, and Marfa's refusal then lapses the sign-in.
        const refused = marfaRefused(error);
        if (refused) return this.lapse({ forgetClient: refused === 'client' });
        throw new ProblemError({ kind: 'unreachable', origin: connection.discovery.issuer });
      }
      await this.deps.local.set({
        [TOKENS]: next,
        [CONNECTION]: { ...connection, scope: next.scope || connection.scope },
      });
      return next.accessToken;
    });
  }

  /**
   * Runs `use` with a client for the owner's Marfa. An answer of 401 to a token believed fresh refreshes it
   * once and runs `use` again; Marfa's own 401 to the new token too lapses the sign-in.
   */
  async withMarfa<T>(use: (marfa: MarfaClient) => Promise<{ response: Response } & T>): Promise<T> {
    const connection = await this.connection();
    if (connection?.status !== 'connected')
      throw new SignedOutError(connection?.status === 'lapsed');
    const client = (credential: string) =>
      createClient({
        baseUrl: connection.discovery.issuer,
        credential,
        fetch: (input) => this.deps.fetch(input),
      });
    const token = await this.accessToken();
    const answer = await use(client(token));
    if (answer.response.status !== 401) return answer;
    const fresh = await this.accessToken({ replacing: token });
    const again = await use(client(fresh));
    if (again.response.status !== 401 || !fromMarfa(again.response)) return again;
    await this.deps.locks.request(LOCK, async () => {
      // Another context may have replaced the token meanwhile, and its answer is still to come.
      if ((await this.tokens())?.accessToken === fresh) await this.lapse();
    });
    return again;
  }

  async loadUsername(): Promise<void> {
    try {
      const { data } = await this.withMarfa((marfa) => marfa.GET('/profile'));
      await this.deps.locks.request(LOCK, async () => {
        const connection = await this.connection();
        if (connection && data?.username) {
          await this.deps.local.set({ [CONNECTION]: { ...connection, username: data.username } });
        }
      });
    } catch {
      // The name is only shown; a connection without it still works.
    }
  }

  /**
   * Ends the approval at Marfa when it can be reached, then forgets the tokens, and the address too with
   * `forgetAddress`. Answers whether Marfa confirmed the approval ended, which only revoking a refresh token does.
   */
  async disconnect(options: { forgetAddress?: boolean } = {}): Promise<boolean> {
    return this.deps.locks.request(LOCK, async () => {
      const connection = await this.connection();
      const tokens = await this.tokens();
      let confirmed = false;
      if (connection && connection.clientId !== '' && tokens) {
        const { discovery, clientId } = connection;
        if (tokens.refreshToken !== null) {
          confirmed = await revoke(this.deps.fetch, discovery, clientId, tokens.refreshToken);
        } else {
          await revoke(this.deps.fetch, discovery, clientId, tokens.accessToken);
        }
      }
      await this.deps.local.remove(
        options.forgetAddress ? [CONNECTION, TOKENS, LAST_ADDRESS] : [CONNECTION, TOKENS],
      );
      return confirmed;
    });
  }

  private async freshToken(replacing?: string): Promise<string | null> {
    const tokens = await this.tokens();
    if (!tokens || tokens.accessToken === replacing) return null;
    return tokens.expiresAt - EARLY_MS > this.deps.now() ? tokens.accessToken : null;
  }

  /** Called holding the lock. */
  private async lapse({ forgetClient = false } = {}): Promise<never> {
    const connection = await this.connection();
    await this.deps.local.remove(TOKENS);
    if (connection) {
      const clientId = forgetClient ? '' : connection.clientId;
      await this.deps.local.set({ [CONNECTION]: { ...connection, status: 'lapsed', clientId } });
    }
    throw new SignedOutError(true);
  }

  /** Replaces the connection's client `from` with `to`, unless another approval replaced it meanwhile. */
  private async setClient(from: string, to: string): Promise<void> {
    await this.deps.locks.request(LOCK, async () => {
      const connection = await this.connection();
      if (connection?.clientId === from) {
        await this.deps.local.set({ [CONNECTION]: { ...connection, clientId: to } });
      }
    });
  }

  private async connection(): Promise<Connection | null> {
    const stored = await this.deps.local.get(CONNECTION);
    return (stored[CONNECTION] as Connection | undefined) ?? null;
  }

  private async tokens(): Promise<Tokens | null> {
    const stored = await this.deps.local.get(TOKENS);
    return (stored[TOKENS] as Tokens | undefined) ?? null;
  }
}
