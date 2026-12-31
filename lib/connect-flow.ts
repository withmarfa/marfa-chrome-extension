import { parseAddress, shownAddress } from './address';
import { ProblemError, wordsFor, type Problem } from './problems';
import type { Begin, Began, Status } from './session';

export interface FlowDeps {
  /** Whether the extension may reach `origin` already. Called before `requestAccess`, never awaited first. */
  hadAccess: (origin: string) => Promise<boolean>;
  /** Chrome's own prompt for `origin`. Called before anything is awaited, while the click still counts. */
  requestAccess: (origin: string) => Promise<boolean>;
  removeAccess: (origin: string) => Promise<void>;
  begin: (begin: Begin) => Promise<Began>;
  /** Opens Marfa's page, and answers the address it ends at, or `null` when the window was closed. */
  launch: (url: string) => Promise<string | null>;
  finish: (answer: string | null) => Promise<Status>;
}

export type Outcome =
  | { kind: 'connected'; status: Status }
  | { kind: 'problem'; problem: Problem }
  | { kind: 'needs-access'; origin: string };

function problemOf(error: unknown): Problem {
  if (error instanceof ProblemError) return error.problem;
  if (typeof error === 'object' && error !== null && 'problem' in error) {
    const { problem } = error as { problem: Problem | null };
    if (problem) return problem;
  }
  throw error;
}

async function approve(begin: Begin, deps: FlowDeps): Promise<Outcome> {
  try {
    const began = await deps.begin(begin);
    if ('needsAccess' in began) return { kind: 'needs-access', origin: began.needsAccess };
    const answer = await deps.launch(began.url);
    return { kind: 'connected', status: await deps.finish(answer) };
  } catch (error) {
    return { kind: 'problem', problem: problemOf(error) };
  }
}

/**
 * Signs in for `begin`. Chrome asks for the address it names first, so call it from the click that asks, before
 * anything is awaited. Access given here is given back unless the sign-in succeeds.
 */
export async function signIn(begin: Begin, deps: FlowDeps): Promise<Outcome> {
  const { origin } = begin;
  if (origin === undefined) return approve(begin, deps);
  const had = deps.hadAccess(origin);
  const granted = deps.requestAccess(origin);
  const hadBefore = await had;
  if (!(await granted)) return { kind: 'problem', problem: { kind: 'access-refused', origin } };
  const outcome = await approve(begin, deps);
  if (!hadBefore && outcome.kind !== 'connected') await deps.removeAccess(origin);
  return outcome;
}

/** Connects to the Marfa at the address the owner typed. Call it from the click that asks. */
export async function connect(text: string, deps: FlowDeps): Promise<Outcome> {
  const parsed = parseAddress(text);
  if ('problem' in parsed) return { kind: 'problem', problem: { kind: parsed.problem } };
  return signIn({ purpose: 'connect', origin: parsed.origin }, deps);
}

/** Whether the connection is still the one it was `before`, so that an address its Marfa named still counts. */
export function sameConnection(before: Status, now: Status): boolean {
  return before.state !== 'none' && now.state !== 'none' && before.origin === now.origin;
}

/** What a page says once the sign-in that `button` starts has stopped: why, and that `kept` is as it was. */
export function wordsAfter(
  outcome: Exclude<Outcome, { kind: 'connected' }>,
  button: string,
  kept?: Status,
): string {
  if (outcome.kind === 'needs-access') {
    const next = kept?.state === 'lapsed' ? 'Sign In Again' : button;
    return `Your Marfa signs in at ${shownAddress(outcome.origin)}. Click ${next} to let Marfa for Chrome reach it.`;
  }
  const words = wordsFor(outcome.problem);
  if (kept === undefined || kept.state === 'none') return words;
  const still = kept.state === 'connected' ? 'connected to' : 'signed out of';
  return `${words} You’re still ${still} ${shownAddress(kept.origin)}.`;
}
