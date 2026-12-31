import {
  CONTRACT_HEADER,
  ContractMismatchError,
  createClient,
  createSignIn,
  readAuthorizationServer,
  SignInInterruptedError,
  SignInMismatchError,
  SignInRefusedError,
  type AppRegistration,
  type AuthorizationRequest,
  type AuthorizationServer,
  type MarfaClient,
  type SignInOptions,
  type Tokens,
} from '@withmarfa/client';
import { covers } from './address';
import { ProblemError } from './problems';
import { FIRST_SCOPES, scopeList, scopeWithTypes } from './scopes';

/** One storage area, as `chrome.storage.local` and `chrome.storage.session` offer it. */
export interface Area {
  get(key: string | string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(key: string | string[]): Promise<void>;
}

export interface SessionDeps {
  fetch: NonNullable<SignInOptions['fetch']>;
  /** `chrome.storage.local`: the connection and its tokens, on this computer only. */
  local: Area;
  /** `chrome.storage.session`: an approval under way, kept while the worker restarts. */
  pending: Area;
  locks: LockManager;
  redirectUri: string;
  allSites: () => Promise<boolean>;
  removeAccess: (origin: string) => Promise<void>;
}

export interface Connection {
  status: 'connected' | 'lapsed';
  server: AuthorizationServer;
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

/** What to sign in for. `origin` is the address the owner has allowed: typed, or where their Marfa moved to. */
export type Begin =
  | { purpose: 'connect'; origin: string }
  | { purpose: 'again'; origin?: string }
  | { purpose: 'more'; types: string[]; origin?: string };

/** The page to open, or the address this Marfa signs in at, which the owner has to allow first. */
export type Began = { url: string } | { needsAccess: string };

/** An access token, and the address of the Marfa that gave it, the only one it may be sent to. */
export interface Access {
  origin: string;
  token: string;
}

interface Pending {
  purpose: Begin['purpose'];
  server: AuthorizationServer;
  request: AuthorizationRequest;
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

/** Marfa's refusals of a refresh that end the sign-in: the grant is gone, or the client is. */
const ENDED = new Set(['invalid_grant', 'invalid_client']);

const registration = (redirectUri: string, scope: string): AppRegistration => ({
  client_name: 'Marfa for Chrome',
  software_id: 'so.marfa.chrome',
  application_type: 'native',
  redirect_uris: [redirectUri],
  grant_types: ['authorization_code', 'refresh_token'],
  response_types: ['code'],
  token_endpoint_auth_method: 'none',
  scope,
});

/** The address to sign in at instead, when that is why reading the metadata at `origin` stopped. */
function signsInAt(origin: string, error: unknown): string | null {
  if (!(error instanceof SignInMismatchError)) return null;
  if (error.reason === 'another_issuer') return error.issuer ?? null;
  return error.reason === 'redirected' && origin.startsWith('http:')
    ? origin.replace(/^http:/, 'https:')
    : null;
}

function problemAt(origin: string, error: unknown): ProblemError {
  if (error instanceof SignInInterruptedError || error instanceof ContractMismatchError) {
    return new ProblemError({ kind: 'unreachable', origin });
  }
  if (
    error instanceof SignInMismatchError &&
    (error.reason === 'not_authorization_server' || error.reason === 'redirected')
  ) {
    return new ProblemError({ kind: 'not-marfa', origin });
  }
  return new ProblemError({ kind: 'refused', origin });
}

export class Session {
  private readonly options: SignInOptions;

  constructor(private readonly deps: SessionDeps) {
    this.options = { fetch: deps.fetch, timeoutMs: 15_000 };
  }

  async status(): Promise<Status> {
    const connection = await this.connection();
    if (!connection) {
      const stored = await this.deps.local.get(LAST_ADDRESS);
      const lastAddress = stored[LAST_ADDRESS];
      return { state: 'none', lastAddress: typeof lastAddress === 'string' ? lastAddress : null };
    }
    const signed: Signed = {
      origin: connection.server.issuer,
      username: connection.username,
      scope: connection.scope,
    };
    return connection.status === 'connected'
      ? { state: 'connected', ...signed }
      : { state: 'lapsed', ...signed };
  }

  /**
   * Starts an approval at the address this Marfa signs in at now. When that isn't the address asked, nothing is
   * sent to it: it is answered, for the owner to allow.
   */
  async begin(request: Begin): Promise<Began> {
    const { origin, clientId, scope } = await this.asking(request);
    const { redirectUri } = this.deps;
    try {
      const server = await readAuthorizationServer(origin, this.options);
      const signIn = createSignIn({ server, ...this.options });
      const approval = await signIn.authorizationRequest({
        clientId:
          clientId !== null && (await signIn.isRegistered(clientId))
            ? clientId
            : (await signIn.register(registration(redirectUri, scope))).client_id,
        redirectUri,
        scope,
      });
      const pending: Pending = { purpose: request.purpose, server, request: approval };
      await this.deps.pending.set({ [PENDING]: pending });
      return { url: approval.url };
    } catch (error) {
      const needsAccess = signsInAt(origin, error);
      if (needsAccess !== null) return { needsAccess };
      throw problemAt(origin, error);
    }
  }

  /** The address, client and scope to ask Marfa with, from the connection unless `request` makes a new one. */
  private async asking(
    request: Begin,
  ): Promise<{ origin: string; clientId: string | null; scope: string }> {
    if (request.purpose === 'connect') {
      return { origin: request.origin, clientId: null, scope: FIRST_SCOPES.join(' ') };
    }
    const connection = await this.connection();
    if (!connection) throw new SignedOutError(false);
    if (request.purpose === 'more' && connection.status !== 'connected') {
      throw new SignedOutError(true);
    }
    return {
      origin: request.origin ?? connection.server.issuer,
      clientId: connection.clientId,
      scope:
        request.purpose === 'again'
          ? scopeList(`${FIRST_SCOPES.join(' ')} ${connection.scope}`).join(' ')
          : scopeWithTypes(connection.scope, request.types),
    };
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
    const { purpose, server, request } = pending;
    let tokens: Tokens;
    try {
      tokens = await createSignIn({ server, ...this.options }).exchange(request, { url: answer });
    } catch (error) {
      if (error instanceof SignInRefusedError && error.code === 'access_denied') {
        throw new ProblemError({ kind: 'denied' });
      }
      throw problemAt(server.issuer, error);
    }
    const previous = await this.deps.locks.request(LOCK, async () => {
      const replaced = await this.connection();
      const connection: Connection = {
        status: 'connected',
        server,
        clientId: request.clientId,
        username: purpose === 'more' ? (replaced?.username ?? null) : null,
        scope: tokens.scope,
      };
      await this.deps.local.set({
        [CONNECTION]: connection,
        [TOKENS]: tokens,
        [LAST_ADDRESS]: server.issuer,
      });
      return replaced;
    });
    if (
      previous &&
      !covers(previous.server.issuer, server.issuer) &&
      !(await this.deps.allSites())
    ) {
      await this.deps.removeAccess(previous.server.issuer);
    }
    if (purpose !== 'more') await this.loadUsername();
    return this.status();
  }

  /**
   * A fresh access token, other than `refused`. Callers in every context share one refresh: the lock spans
   * reading, refreshing and saving, because Marfa ends the whole chain when a refresh token is used twice.
   */
  async accessToken(refused?: string): Promise<Access> {
    const fresh = await this.freshToken(refused);
    if (fresh) return fresh;
    return this.deps.locks.request(LOCK, async () => {
      const again = await this.freshToken(refused);
      if (again) return again;
      const { connection, tokens } = await this.signedIn();
      if (connection?.status !== 'connected' || !tokens) {
        throw new SignedOutError(connection?.status === 'lapsed');
      }
      const { refresh_token: refreshToken } = tokens;
      if (refreshToken === undefined) return this.lapse();
      const { server, clientId } = connection;
      let next: Tokens;
      try {
        next = await createSignIn({ server, ...this.options }).refresh({ clientId, refreshToken });
      } catch (error) {
        // Sending the same refresh token again is safe here: if Marfa spent it, the tokens that replaced it
        // never arrived, so ending their chain loses nothing, and Marfa's refusal then lapses the sign-in.
        if (error instanceof SignInRefusedError && ENDED.has(error.code)) return this.lapse();
        throw new ProblemError({ kind: 'unreachable', origin: server.issuer });
      }
      await this.deps.local.set({
        [TOKENS]: next,
        [CONNECTION]: { ...connection, scope: next.scope },
      });
      return { origin: server.issuer, token: next.access_token };
    });
  }

  /**
   * Runs `use` with a client for the owner's Marfa. An answer of 401 to a token believed fresh refreshes it
   * once and runs `use` again, at the new address if the owner has signed in at another one meanwhile; Marfa's
   * own 401 to the new token too lapses the sign-in.
   */
  async withMarfa<T>(use: (marfa: MarfaClient) => Promise<{ response: Response } & T>): Promise<T> {
    const send = ({ origin, token }: Access) =>
      use(
        createClient({
          baseUrl: origin,
          credential: token,
          fetch: (input) => this.deps.fetch(input),
        }),
      );
    const access = await this.accessToken();
    const answer = await send(access);
    if (answer.response.status !== 401) return answer;
    const fresh = await this.accessToken(access.token);
    const again = await send(fresh);
    if (again.response.status !== 401 || !again.response.headers.has(CONTRACT_HEADER)) return again;
    await this.deps.locks.request(LOCK, async () => {
      // Another context may have replaced the token meanwhile, and its answer is still to come.
      if ((await this.signedIn()).tokens?.access_token === fresh.token) await this.lapse();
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
      const { connection, tokens } = await this.signedIn();
      let confirmed = false;
      if (connection && tokens) {
        const { server, clientId } = connection;
        const { access_token: accessToken, refresh_token: refreshToken } = tokens;
        try {
          const signIn = createSignIn({ server, ...this.options });
          await signIn.revoke({ clientId, token: refreshToken ?? accessToken });
          confirmed = refreshToken !== undefined;
        } catch {
          // The tokens are forgotten all the same, and the owner is told Marfa didn't confirm it.
        }
      }
      await this.deps.local.remove(
        options.forgetAddress ? [CONNECTION, TOKENS, LAST_ADDRESS] : [CONNECTION, TOKENS],
      );
      return confirmed;
    });
  }

  private async freshToken(refused?: string): Promise<Access | null> {
    const { connection, tokens } = await this.signedIn();
    if (!connection || !tokens || tokens.access_token === refused) return null;
    return tokens.expires_at - EARLY_MS > Date.now()
      ? { origin: connection.server.issuer, token: tokens.access_token }
      : null;
  }

  /** Called holding the lock. */
  private async lapse(): Promise<never> {
    const connection = await this.connection();
    await this.deps.local.remove(TOKENS);
    if (connection)
      await this.deps.local.set({ [CONNECTION]: { ...connection, status: 'lapsed' } });
    throw new SignedOutError(true);
  }

  private async connection(): Promise<Connection | null> {
    return (await this.signedIn()).connection;
  }

  /** Read at once, so that no token is taken for another address than its own while a sign-in ends. */
  private async signedIn(): Promise<{ connection: Connection | null; tokens: Tokens | null }> {
    const stored = await this.deps.local.get([CONNECTION, TOKENS]);
    const connection = stored[CONNECTION] as Partial<Connection> | undefined;
    const tokens = stored[TOKENS] as Tokens | undefined;
    // A connection stored without `server` can't be used, so the owner connects again.
    return {
      connection: connection?.server ? (connection as Connection) : null,
      tokens: tokens ?? null,
    };
  }
}
