import { ContractMismatchError, type MarfaClient } from '@withmarfa/client';
import { ProblemError, type Problem } from './problems';

/** What `@withmarfa/client` answers for one request. */
export interface Answer<T> {
  data?: T;
  error?: unknown;
  response: Response;
}

/** The owner's Marfa, for one piece of work: each `send` is one request, made again once after a 401 by `Session`. */
export interface Marfa {
  origin: string;
  send<T>(use: (client: MarfaClient) => Promise<Answer<T>>): Promise<T>;
}

function codeOf(body: unknown): string {
  const error = (body as { error?: { code?: unknown } } | undefined)?.error;
  return typeof error?.code === 'string' ? error.code : 'unknown';
}

function problemFor(status: number, code: string, body: unknown): Problem {
  if (status === 403 && (code === 'type_not_permitted' || code === 'edge_type_not_permitted')) {
    const details = (body as { error?: { details?: { type?: unknown } } }).error?.details;
    return { kind: 'not-allowed', type: typeof details?.type === 'string' ? details.type : null };
  }
  if (status === 404) return { kind: 'gone' };
  if (status === 409 && code === 'version_conflict') return { kind: 'conflict' };
  return { kind: 'not-saved', code };
}

/** Marfa answered and refused. `code` is Marfa's error code, which the saving logic decides on. */
export class RefusedError extends ProblemError {
  readonly code: string;
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    const code = codeOf(body);
    super(problemFor(status, code, body));
    this.code = code;
    this.name = 'RefusedError';
  }
}

/** Statuses that say Marfa, or something in front of it, can't answer now. */
const BUSY = new Set([408, 429]);

/** Every answer read the same way: data, a refusal, a lapsed sign-in, or unreachable. */
export function marfaOver(
  origin: string,
  withMarfa: <T>(use: (client: MarfaClient) => Promise<Answer<T>>) => Promise<Answer<T>>,
): Marfa {
  const unreachable = () => new ProblemError({ kind: 'unreachable', origin });
  return {
    origin,
    async send<T>(use: (client: MarfaClient) => Promise<Answer<T>>): Promise<T> {
      let answer: Answer<T>;
      try {
        answer = await withMarfa(use);
      } catch (error) {
        if (error instanceof TypeError || error instanceof ContractMismatchError)
          throw unreachable();
        throw error;
      }
      const { response } = answer;
      if (response.ok) return answer.data as T;
      // `withMarfa` throws `SignedOutError` when it lapses the sign-in; a 401 it answers kept it.
      if (response.status === 401) throw unreachable();
      if (response.status >= 500 || BUSY.has(response.status)) throw unreachable();
      throw new RefusedError(response.status, answer.error);
    },
  };
}
