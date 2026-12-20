import { browser } from 'wxt/browser';
import type { KindView } from './mapping';
import type { PageRead } from './page-read';
import type { Problem } from './problems';
import type { Begin, Began, Status } from './session';
import type { Kind } from './sources';

/** What a page asks the service worker, which holds the tokens and makes every request to Marfa. */
export type Request =
  | { kind: 'status' }
  | { kind: 'begin'; begin: Begin }
  | { kind: 'finish'; answer: string | null }
  | { kind: 'refresh-profile' }
  | { kind: 'disconnect' }
  | { kind: 'change-address' }
  | { kind: 'kinds' }
  | { kind: 'page-values'; tabId: number };

export interface Answers {
  status: Status;
  begin: Began;
  finish: Status;
  'refresh-profile': Status;
  disconnect: { confirmed: boolean };
  'change-address': { confirmed: boolean };
  kinds: Record<Kind, KindView>;
  'page-values': PageRead;
}

export type Reply<K extends Request['kind']> =
  { ok: true; value: Answers[K] } | { ok: false; problem: Problem | null; signedOut?: boolean };

/** Thrown in a page when the worker answered with a refusal. */
export class AskError extends Error {
  constructor(
    readonly problem: Problem | null,
    readonly signedOut: boolean,
  ) {
    super(problem?.kind ?? (signedOut ? 'signed-out' : 'failed'));
    this.name = 'AskError';
  }
}

export async function ask<R extends Request>(request: R): Promise<Answers[R['kind']]> {
  const reply = await browser.runtime.sendMessage<R, Reply<R['kind']>>(request);
  if (reply.ok) return reply.value;
  throw new AskError(reply.problem, reply.signedOut === true);
}
