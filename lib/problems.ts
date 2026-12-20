import { shownAddress } from './address';

/** Why connecting or signing in stopped. Each has the words the Connect page shows. */
export type Problem =
  | { kind: 'empty' }
  | { kind: 'invalid' }
  | { kind: 'access-refused'; origin: string }
  | { kind: 'unreachable'; origin: string }
  | { kind: 'not-marfa'; origin: string }
  | { kind: 'canceled' }
  | { kind: 'denied' }
  | { kind: 'refused'; origin: string };

export class ProblemError extends Error {
  constructor(readonly problem: Problem) {
    super(problem.kind);
    this.name = 'ProblemError';
  }
}

export function wordsFor(problem: Problem): string {
  switch (problem.kind) {
    case 'empty':
      return 'Enter your Marfa’s address.';
    case 'invalid':
      return 'Enter a web address, such as marfa.example.com.';
    case 'access-refused':
      return `To connect, allow Marfa for Chrome to reach ${shownAddress(problem.origin)}.`;
    case 'unreachable':
      return `Can’t reach ${shownAddress(problem.origin)}. Check the address and your connection, then try again.`;
    case 'not-marfa':
      return `${shownAddress(problem.origin)} isn’t a Marfa. Check the address and try again.`;
    case 'canceled':
      return 'Connecting was canceled.';
    case 'denied':
      return 'Marfa for Chrome wasn’t allowed to connect.';
    case 'refused':
      return `${shownAddress(problem.origin)} didn’t finish signing in. Try again.`;
  }
}
