import { parseAddress } from './address';
import { ProblemError, type Problem } from './problems';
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

function secureTwin(origin: string): string {
  return origin.replace(/^http:/, 'https:');
}

function reachedAt(outcome: Outcome): string | null {
  if (outcome.kind === 'needs-access') return outcome.origin;
  if (outcome.kind === 'connected' && outcome.status.state !== 'none') return outcome.status.origin;
  return null;
}

async function approve(deps: FlowDeps, begin: Begin): Promise<Outcome> {
  const began = await deps.begin(begin);
  if ('needsAccess' in began) return { kind: 'needs-access', origin: began.needsAccess };
  const answer = await deps.launch(began.url);
  return { kind: 'connected', status: await deps.finish(answer) };
}

/** Connects to the Marfa at the address the owner typed. Call it from the click that asks. */
export async function connect(text: string, deps: FlowDeps): Promise<Outcome> {
  const parsed = parseAddress(text);
  if ('problem' in parsed) return { kind: 'problem', problem: { kind: parsed.problem } };
  const { origin } = parsed;
  const had = deps.hadAccess(origin);
  const granted = deps.requestAccess(origin);
  const hadBefore = await had;
  if (!(await granted)) return { kind: 'problem', problem: { kind: 'access-refused', origin } };
  try {
    const outcome = await approve(deps, { purpose: 'connect', origin });
    if (!hadBefore && origin.startsWith('http:') && reachedAt(outcome) === secureTwin(origin)) {
      await deps.removeAccess(origin);
    }
    return outcome;
  } catch (error) {
    const problem = problemOf(error);
    if (!hadBefore && (problem.kind === 'not-marfa' || problem.kind === 'unreachable')) {
      await deps.removeAccess(origin);
    }
    return { kind: 'problem', problem };
  }
}

/** Signs in again to the Marfa the extension is connected to, keeping its address. */
export async function signInAgain(deps: FlowDeps): Promise<Outcome> {
  try {
    return await approve(deps, { purpose: 'again' });
  } catch (error) {
    return { kind: 'problem', problem: problemOf(error) };
  }
}

/** Asks Marfa to let the extension write items of `types` too, by signing in again for them. */
export async function allowTypes(types: string[], deps: FlowDeps): Promise<Outcome> {
  try {
    return await approve(deps, { purpose: 'more', types });
  } catch (error) {
    return { kind: 'problem', problem: problemOf(error) };
  }
}
