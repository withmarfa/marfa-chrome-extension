import { shownAddress } from './address';

/** Why connecting, signing in or saving stopped. Each has words a page can show. */
export type Problem =
  | { kind: 'empty' }
  | { kind: 'invalid' }
  | { kind: 'access-refused'; origin: string }
  | { kind: 'unreachable'; origin: string }
  | { kind: 'not-marfa'; origin: string }
  | { kind: 'canceled' }
  | { kind: 'denied' }
  | { kind: 'refused'; origin: string }
  | { kind: 'not-allowed'; type: string | null }
  | { kind: 'gone' }
  | { kind: 'conflict' }
  | { kind: 'not-saved'; code: string }
  | { kind: 'no-type' }
  | { kind: 'missing-field'; field: string }
  | { kind: 'no-article' }
  | { kind: 'no-image'; needsAccess: boolean }
  | { kind: 'not-image' }
  | { kind: 'image-too-large' }
  | { kind: 'highlights-off' };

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
    case 'not-allowed':
      return 'Marfa for Chrome isn’t allowed to save this type yet. Allow it in Marfa from Settings.';
    case 'gone':
      return 'This item is no longer in your Marfa.';
    case 'conflict':
      return 'This page kept changing in your Marfa, so your change wasn’t saved. Try again.';
    case 'not-saved':
      return 'Your Marfa didn’t save this.';
    case 'no-type':
      return 'Your Marfa has no type to save this as. Choose one in Settings.';
    case 'missing-field':
      return `Can’t change this page’s type, because ${problem.field} is empty.`;
    case 'no-article':
      return 'Marfa for Chrome found no article text on this page.';
    case 'no-image':
      return problem.needsAccess
        ? 'Can’t get this image. To save images from other sites, allow access to all sites in Settings.'
        : 'Can’t get this image.';
    case 'not-image':
      return 'This isn’t an image Marfa for Chrome can save.';
    case 'image-too-large':
      return 'This image is larger than 50 MB.';
    case 'highlights-off':
      return 'Highlights are turned off in Settings.';
  }
}
