import { describe, expect, it, vi } from 'vitest';
import {
  connect,
  sameConnection,
  signIn,
  wordsAfter,
  type FlowDeps,
  type Outcome,
} from '../lib/connect-flow';
import { ProblemError } from '../lib/problems';
import type { Begin, Status } from '../lib/session';

const MARFA = 'https://marfa.example.com';
const MOVED = 'https://new.example.com';
const CONNECTED: Status = { state: 'connected', origin: MARFA, username: 'mira', scope: '' };

function flow(overrides: Partial<FlowDeps> = {}) {
  const calls: string[] = [];
  const deps: FlowDeps = {
    hadAccess: vi.fn(() => {
      calls.push('hadAccess');
      return Promise.resolve(false);
    }),
    requestAccess: vi.fn((origin: string) => {
      calls.push(`requestAccess ${origin}`);
      return Promise.resolve(true);
    }),
    removeAccess: vi.fn((origin: string) => {
      calls.push(`removeAccess ${origin}`);
      return Promise.resolve();
    }),
    begin: vi.fn(() => {
      calls.push('begin');
      return Promise.resolve({ url: `${MARFA}/oauth/authorize?state=s` });
    }),
    launch: vi.fn(() => Promise.resolve('https://id.chromiumapp.org/?code=c')),
    finish: vi.fn(() => Promise.resolve(CONNECTED)),
    ...overrides,
  };
  return { deps, calls };
}

describe('connect', () => {
  it('asks Chrome for the address before it awaits anything, then approves', async () => {
    const { deps, calls } = flow();
    const outcome = connect('marfa.example.com', deps);
    expect(calls).toEqual(['hadAccess', `requestAccess ${MARFA}`]);
    expect(await outcome).toEqual({ kind: 'connected', status: CONNECTED });
    expect(deps.begin).toHaveBeenCalledWith({ purpose: 'connect', origin: MARFA });
    expect(deps.removeAccess).not.toHaveBeenCalled();
  });

  it('names an address it cannot read without asking Chrome', async () => {
    const { deps } = flow();
    expect(await connect('', deps)).toEqual({ kind: 'problem', problem: { kind: 'empty' } });
    expect(deps.requestAccess).not.toHaveBeenCalled();
  });

  it('names refused access and starts nothing', async () => {
    const { deps } = flow({ requestAccess: () => Promise.resolve(false) });
    expect(await connect(MARFA, deps)).toEqual({
      kind: 'problem',
      problem: { kind: 'access-refused', origin: MARFA },
    });
    expect(deps.begin).not.toHaveBeenCalled();
  });

  it.each<[string, Partial<FlowDeps>, Outcome]>([
    [
      'the address is not a Marfa',
      { begin: () => Promise.reject(new ProblemError({ kind: 'not-marfa', origin: MARFA })) },
      { kind: 'problem', problem: { kind: 'not-marfa', origin: MARFA } },
    ],
    [
      'the window is closed',
      { finish: () => Promise.reject(new ProblemError({ kind: 'canceled' })) },
      { kind: 'problem', problem: { kind: 'canceled' } },
    ],
    [
      'the Marfa signs in elsewhere',
      { begin: () => Promise.resolve({ needsAccess: MOVED }) },
      { kind: 'needs-access', origin: MOVED },
    ],
  ])('gives back the access it was just given when %s', async (_name, overrides, outcome) => {
    const { deps } = flow(overrides);
    expect(await connect(MARFA, deps)).toEqual(outcome);
    expect(deps.removeAccess).toHaveBeenCalledExactlyOnceWith(MARFA);
    const { deps: before } = flow({ ...overrides, hadAccess: () => Promise.resolve(true) });
    expect(await connect(MARFA, before)).toEqual(outcome);
    expect(before.removeAccess).not.toHaveBeenCalled();
  });

  it('reads a problem the worker sent back', async () => {
    const { deps } = flow({
      finish: () =>
        Promise.reject(Object.assign(new Error('canceled'), { problem: { kind: 'canceled' } })),
    });
    expect(await connect(MARFA, deps)).toEqual({ kind: 'problem', problem: { kind: 'canceled' } });
  });
});

describe.each([
  { purpose: 'again' },
  { purpose: 'more', types: ['user.reading'] },
] satisfies Begin[])('signing in to the connected Marfa: %o', (begin) => {
  it('asks Chrome for nothing at the address it holds', async () => {
    const { deps } = flow();
    expect(await signIn(begin, deps)).toEqual({ kind: 'connected', status: CONNECTED });
    expect(deps.begin).toHaveBeenCalledWith(begin);
    expect(deps.requestAccess).not.toHaveBeenCalled();
  });

  it('asks Chrome for the address it moved to before it awaits anything', async () => {
    const { deps, calls } = flow();
    const outcome = signIn({ ...begin, origin: MOVED }, deps);
    expect(calls).toEqual(['hadAccess', `requestAccess ${MOVED}`]);
    expect(await outcome).toEqual({ kind: 'connected', status: CONNECTED });
    expect(deps.begin).toHaveBeenCalledWith({ ...begin, origin: MOVED });
  });

  it('starts nothing at the address it moved to when the owner refuses access', async () => {
    const { deps } = flow({ requestAccess: () => Promise.resolve(false) });
    expect(await signIn({ ...begin, origin: MOVED }, deps)).toEqual({
      kind: 'problem',
      problem: { kind: 'access-refused', origin: MOVED },
    });
    expect(deps.begin).not.toHaveBeenCalled();
  });
});

describe('what a page says once a sign-in stopped', () => {
  const canceled: Outcome = { kind: 'problem', problem: { kind: 'canceled' } };

  it('names the address the Marfa signs in at and the button to click', () => {
    expect(wordsAfter({ kind: 'needs-access', origin: MOVED }, 'Sign In Again')).toBe(
      'Your Marfa signs in at new.example.com. Click Sign In Again to let Marfa for Chrome reach it.',
    );
  });

  it('names Sign In Again once the sign-in has lapsed, as Allow in Marfa is gone then', () => {
    const moved: Outcome = { kind: 'needs-access', origin: MOVED };
    expect(wordsAfter(moved, 'Allow in Marfa', CONNECTED)).toContain('Click Allow in Marfa to');
    expect(wordsAfter(moved, 'Allow in Marfa', { ...CONNECTED, state: 'lapsed' })).toBe(
      'Your Marfa signs in at new.example.com. Click Sign In Again to let Marfa for Chrome reach it.',
    );
  });

  it('says the connection is as it was', () => {
    expect(wordsAfter(canceled, 'Continue')).toBe('Connecting was canceled.');
    expect(wordsAfter(canceled, 'Allow in Marfa', CONNECTED)).toBe(
      'Connecting was canceled. You’re still connected to marfa.example.com.',
    );
    expect(wordsAfter(canceled, 'Sign In Again', { ...CONNECTED, state: 'lapsed' })).toBe(
      'Connecting was canceled. You’re still signed out of marfa.example.com.',
    );
  });
});

describe('whether an address named for a connection still counts', () => {
  const none: Status = { state: 'none', lastAddress: MARFA };

  it.each<[string, Status, Status, boolean]>([
    ['the connection stands', CONNECTED, CONNECTED, true],
    ['its sign-in lapses', CONNECTED, { ...CONNECTED, state: 'lapsed' }, true],
    ['another Marfa is connected', CONNECTED, { ...CONNECTED, origin: MOVED }, false],
    ['it is disconnected', CONNECTED, none, false],
    ['a Marfa is connected after that', none, CONNECTED, false],
  ])('when %s', (_name, before, now, same) => {
    expect(sameConnection(before, now)).toBe(same);
  });
});
