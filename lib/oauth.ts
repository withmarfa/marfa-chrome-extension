import { CONTRACT_HEADER } from '@withmarfa/client';
import { challengeFor, randomToken } from './pkce';
import { ProblemError } from './problems';

export type Fetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface Discovery {
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint: string;
  revocationEndpoint: string | null;
}

export interface Tokens {
  accessToken: string;
  refreshToken: string | null;
  /** Milliseconds since the epoch. */
  expiresAt: number;
  scope: string;
}

/** A refusal from the token endpoint, with its OAuth error code when it sent one. */
export class TokenRefusedError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
    /** Whether Marfa itself answered, not a proxy, a portal or another service in front of it. */
    readonly fromMarfa: boolean,
  ) {
    super(`The token endpoint answered ${String(status)}${code ? ` ${code}` : ''}.`);
    this.name = 'TokenRefusedError';
  }
}

/**
 * What Marfa itself refused, if anything: the grant (`400 invalid_grant`) or the client, which it no longer
 * knows (`401 invalid_client`). Any other answer may come from something in front of Marfa.
 */
export function marfaRefused(error: unknown): 'grant' | 'client' | null {
  if (!(error instanceof TokenRefusedError)) return null;
  return refusal(error.status, error.code, error.fromMarfa);
}

function refusal(
  status: number,
  code: string | null,
  fromMarfa: boolean,
): 'grant' | 'client' | null {
  if (!fromMarfa) return null;
  if (status === 400 && code === 'invalid_grant') return 'grant';
  if (status === 401 && code === 'invalid_client') return 'client';
  return null;
}

/** An http address that redirects; the Marfa behind it may answer at the https one. */
export class RedirectedError extends Error {
  constructor(readonly secureOrigin: string) {
    super(`Redirected; try ${secureOrigin}.`);
    this.name = 'RedirectedError';
  }
}

/** The request got no answer, so the owner's Marfa may or may not have seen it. */
export class UnansweredError extends Error {
  constructor(options?: ErrorOptions) {
    super('Marfa did not answer.', options);
    this.name = 'UnansweredError';
  }
}

const DISCOVERY_PATH = '/.well-known/oauth-authorization-server';
const TIMEOUT_MS = 15_000;

/** Whether Marfa itself answered, rather than a proxy, a portal or a service in front of it. */
export function fromMarfa(response: Response): boolean {
  return (
    response.headers.has(CONTRACT_HEADER) &&
    (response.headers.get('Content-Type') ?? '').startsWith('application/json')
  );
}

// A browser hides a redirect that `redirect: 'manual'` stopped behind status 0; Node shows the status.
function redirected(response: Response): boolean {
  return response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400);
}

async function send(fetcher: Fetch, url: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetcher(url, {
      ...init,
      redirect: 'manual',
      credentials: 'omit',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw new UnansweredError({ cause: error });
  }
}

function stringField(body: Record<string, unknown>, name: string): string | null {
  const value = body[name];
  return typeof value === 'string' && value !== '' ? value : null;
}

function onOrigin(value: string | null, origin: string): string | null {
  if (value === null) return null;
  try {
    return new URL(value).origin === origin ? value : null;
  } catch {
    return null;
  }
}

/**
 * Reads the authorization server metadata at `origin`. Refuses anything that isn't a Marfa: an answer without
 * the contract header, a document that doesn't name the code flow with S256, or an endpoint off the issuer.
 * An http origin that redirects throws `RedirectedError`.
 */
export async function discover(fetcher: Fetch, origin: string): Promise<Discovery> {
  let response: Response;
  try {
    response = await send(fetcher, `${origin}${DISCOVERY_PATH}`, {
      headers: { Accept: 'application/json' },
    });
  } catch {
    throw new ProblemError({ kind: 'unreachable', origin });
  }
  const notMarfa = new ProblemError({ kind: 'not-marfa', origin });
  if (origin.startsWith('http:') && redirected(response)) {
    throw new RedirectedError(origin.replace(/^http:/, 'https:'));
  }
  if (response.status !== 200 || !response.headers.has(CONTRACT_HEADER)) throw notMarfa;
  const body: unknown = await response.json().catch(() => null);
  if (typeof body !== 'object' || body === null) throw notMarfa;
  const fields = body as Record<string, unknown>;

  const issuer = stringField(fields, 'issuer');
  let issuerOrigin: string;
  try {
    issuerOrigin = new URL(issuer ?? '').origin;
  } catch {
    throw notMarfa;
  }
  if (issuer?.replace(/\/$/, '') !== issuerOrigin) throw notMarfa;

  const listed = (name: string, value: string) =>
    Array.isArray(fields[name]) && (fields[name] as unknown[]).includes(value);
  if (!listed('response_types_supported', 'code')) throw notMarfa;
  if (!listed('code_challenge_methods_supported', 'S256')) throw notMarfa;

  const authorizationEndpoint = onOrigin(
    stringField(fields, 'authorization_endpoint'),
    issuerOrigin,
  );
  const tokenEndpoint = onOrigin(stringField(fields, 'token_endpoint'), issuerOrigin);
  const registrationEndpoint = onOrigin(stringField(fields, 'registration_endpoint'), issuerOrigin);
  if (!authorizationEndpoint || !tokenEndpoint || !registrationEndpoint) throw notMarfa;
  return {
    issuer: issuerOrigin,
    authorizationEndpoint,
    tokenEndpoint,
    registrationEndpoint,
    revocationEndpoint: onOrigin(stringField(fields, 'revocation_endpoint'), issuerOrigin),
  };
}

const CLIENT_NAME = 'Marfa for Chrome';
const SOFTWARE_ID = 'so.marfa.chrome';

export async function register(
  fetcher: Fetch,
  discovery: Discovery,
  redirectUri: string,
  scope: string,
): Promise<string> {
  const response = await send(fetcher, discovery.registrationEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      client_name: CLIENT_NAME,
      software_id: SOFTWARE_ID,
      application_type: 'native',
      redirect_uris: [redirectUri],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      scope,
    }),
  });
  const body = (await response.json().catch(() => null)) as { client_id?: unknown } | null;
  if (response.status !== 201 || typeof body?.client_id !== 'string' || body.client_id === '') {
    throw new ProblemError({ kind: 'refused', origin: discovery.issuer });
  }
  return body.client_id;
}

export interface Attempt {
  url: string;
  state: string;
  verifier: string;
}

export async function authorizeAttempt(
  discovery: Discovery,
  clientId: string,
  redirectUri: string,
  scope: string,
): Promise<Attempt> {
  const verifier = randomToken();
  const state = randomToken();
  const url = new URL(discovery.authorizationEndpoint);
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    scope,
    code_challenge: await challengeFor(verifier),
    code_challenge_method: 'S256',
    state,
  }).toString();
  return { url: url.href, state, verifier };
}

/**
 * The code in Marfa's answer at the redirect address, once its `state` and `iss` are checked. A denial is
 * `denied`; any other answer is `refused`.
 */
export function codeFrom(answer: string, attempt: Attempt, discovery: Discovery): string {
  const query = new URL(answer).searchParams;
  if (query.get('state') !== attempt.state) {
    throw new ProblemError({ kind: 'refused', origin: discovery.issuer });
  }
  if (query.get('error') === 'access_denied') throw new ProblemError({ kind: 'denied' });
  const code = query.get('code');
  if (query.has('error') || !code || query.get('iss') !== discovery.issuer) {
    throw new ProblemError({ kind: 'refused', origin: discovery.issuer });
  }
  return code;
}

async function tokenRequest(
  fetcher: Fetch,
  discovery: Discovery,
  form: Record<string, string>,
  now: number,
): Promise<Tokens> {
  const response = await send(fetcher, discovery.tokenEndpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams(form).toString(),
  });
  const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  const accessToken = body ? stringField(body, 'access_token') : null;
  if (response.status !== 200 || !body || !accessToken) {
    throw new TokenRefusedError(
      response.status,
      body ? stringField(body, 'error') : null,
      fromMarfa(response),
    );
  }
  const expiresIn = typeof body.expires_in === 'number' ? body.expires_in : 0;
  return {
    accessToken,
    refreshToken: stringField(body, 'refresh_token'),
    expiresAt: now + expiresIn * 1000,
    scope: stringField(body, 'scope') ?? form.scope ?? '',
  };
}

export function exchangeCode(
  fetcher: Fetch,
  discovery: Discovery,
  clientId: string,
  redirectUri: string,
  code: string,
  verifier: string,
  now: number,
): Promise<Tokens> {
  return tokenRequest(
    fetcher,
    discovery,
    {
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      client_id: clientId,
      code_verifier: verifier,
    },
    now,
  );
}

export async function refreshTokens(
  fetcher: Fetch,
  discovery: Discovery,
  clientId: string,
  previous: Tokens & { refreshToken: string },
  now: number,
): Promise<Tokens> {
  const next = await tokenRequest(
    fetcher,
    discovery,
    { grant_type: 'refresh_token', refresh_token: previous.refreshToken, client_id: clientId },
    now,
  );
  return { ...next, scope: next.scope || previous.scope };
}

async function revocation(
  fetcher: Fetch,
  discovery: Discovery,
  clientId: string,
  token: string,
): Promise<Response | null> {
  if (!discovery.revocationEndpoint) return null;
  try {
    return await send(fetcher, discovery.revocationEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token, client_id: clientId }).toString(),
    });
  } catch {
    return null;
  }
}

/**
 * Revokes a token at Marfa: a refresh token ends the owner's approval, an access token only itself. Answers
 * whether Marfa confirmed it.
 */
export async function revoke(
  fetcher: Fetch,
  discovery: Discovery,
  clientId: string,
  token: string,
): Promise<boolean> {
  const response = await revocation(fetcher, discovery, clientId, token);
  return response?.ok === true && response.headers.has(CONTRACT_HEADER);
}

// Marfa judges the client before the token, and answers 200 for a token it doesn't hold (RFC 7009).
const NO_TOKEN = 'none';

/** Whether Marfa still knows the client. Only Marfa's own `invalid_client` answers no. */
export async function clientKnown(
  fetcher: Fetch,
  discovery: Discovery,
  clientId: string,
): Promise<boolean> {
  const response = await revocation(fetcher, discovery, clientId, NO_TOKEN);
  if (!response) return true;
  const body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  const code = body ? stringField(body, 'error') : null;
  return refusal(response.status, code, fromMarfa(response)) !== 'client';
}
