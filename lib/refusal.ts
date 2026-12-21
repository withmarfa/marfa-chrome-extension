import { AskError } from './messages';
import type { Problem } from './problems';
import type { Status } from './session';

/** What the popup's foot offers after a refusal. */
export type Action = 'try-again' | 'settings' | 'sign-in-again' | 'connect';

export const ACTION_LABELS: Record<Action, string> = {
  'try-again': 'Try Again',
  settings: 'Open Settings',
  'sign-in-again': 'Sign In Again',
  connect: 'Connect',
};

export interface Foot {
  kind: 'foot';
  words: string;
  action: Action;
}

/** `gone`: the saved page was deleted elsewhere. `signed-out`: the popup asks the status for which foot to show. */
type Refusal = Foot | { kind: 'gone' } | { kind: 'signed-out' };

function foot(words: string, action: Action): Foot {
  return { kind: 'foot', words, action };
}

export function readRefusal(error: unknown): Refusal {
  if (!(error instanceof AskError)) return foot('Your Marfa didn’t save this', 'try-again');
  if (error.signedOut) return { kind: 'signed-out' };
  const problem = error.problem;
  switch (problem?.kind) {
    case 'unreachable':
      return foot('Can’t connect to your Marfa', 'try-again');
    case 'missing-field':
      return foot(`Can’t save without ${problem.field}`, 'settings');
    case 'no-type':
      return foot('No type to save this as', 'settings');
    case 'not-allowed':
      return foot('Not allowed to save this type', 'settings');
    case 'gone':
      return { kind: 'gone' };
    case 'conflict':
      return foot('This page kept changing in your Marfa', 'try-again');
    default:
      return foot('Your Marfa didn’t save this', 'try-again');
  }
}

export function signedOutFoot(state: Exclude<Status['state'], 'connected'>): Foot {
  return state === 'lapsed'
    ? foot('Your sign-in to Marfa ended', 'sign-in-again')
    : foot('Not connected to a Marfa', 'connect');
}

/** The foot when Save saved the page but not the highlight of its selection, for this reason when one is known. */
export function highlightFoot(problem: Problem | null): Foot {
  const refusal = readRefusal(new AskError(problem, false));
  return foot('The highlight wasn’t saved', refusal.kind === 'foot' ? refusal.action : 'try-again');
}
