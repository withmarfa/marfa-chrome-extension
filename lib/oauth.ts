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
  ) {
    super(`The token endpoint answered ${String(status)}${code ? ` ${code}` : ''}.`);
    this.name = 'TokenRefusedError';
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
    throw new TokenRefusedError(response.status, body ? stringField(body, 'error') : null);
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

/** Ends the app's tokens and the owner's approval at Marfa. Answers whether Marfa confirmed it. */
export async function revoke(
  fetcher: Fetch,
  discovery: Discovery,
  clientId: string,
  token: string,
): Promise<boolean> {
  if (!discovery.revocationEndpoint) return false;
  try {
    const response = await send(fetcher, discovery.revocationEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token, client_id: clientId }).toString(),
    });
    return response.ok;
  } catch {
    return false;
  }
}
