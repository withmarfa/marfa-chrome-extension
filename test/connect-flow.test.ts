import { describe, expect, it, vi } from 'vitest';
import { allowTypes, connect, signInAgain, type FlowDeps } from '../lib/connect-flow';
import { ProblemError } from '../lib/problems';
import type { Status } from '../lib/session';

const MARFA = 'https://marfa.example.com';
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

  it('gives back access it was just given to an address that is not a Marfa', async () => {
    const { deps } = flow({
      begin: () => Promise.reject(new ProblemError({ kind: 'not-marfa', origin: MARFA })),
    });
    expect(await connect(MARFA, deps)).toEqual({
      kind: 'problem',
      problem: { kind: 'not-marfa', origin: MARFA },
    });
    expect(deps.removeAccess).toHaveBeenCalledWith(MARFA);
  });

  it('keeps access Chrome had already given', async () => {
    const { deps } = flow({
      hadAccess: () => Promise.resolve(true),
      begin: () => Promise.reject(new ProblemError({ kind: 'unreachable', origin: MARFA })),
    });
    await connect(MARFA, deps);
    expect(deps.removeAccess).not.toHaveBeenCalled();
  });

  it('reads a problem the worker sent back', async () => {
    const { deps } = flow({
      finish: () =>
        Promise.reject(Object.assign(new Error('canceled'), { problem: { kind: 'canceled' } })),
    });
    expect(await connect(MARFA, deps)).toEqual({ kind: 'problem', problem: { kind: 'canceled' } });
  });

  it('answers the address to ask for when the Marfa signs in elsewhere', async () => {
    const { deps } = flow({
      begin: () => Promise.resolve({ needsAccess: 'https://signin.example.com' }),
    });
    expect(await connect(MARFA, deps)).toEqual({
      kind: 'needs-access',
      origin: 'https://signin.example.com',
    });
    expect(deps.launch).not.toHaveBeenCalled();
  });

  it('gives back the http access it was just given when Marfa answers at https', async () => {
    const { deps } = flow({
      begin: () => Promise.resolve({ needsAccess: MARFA }),
    });
    expect(await connect('http://marfa.example.com', deps)).toEqual({
      kind: 'needs-access',
      origin: MARFA,
    });
    expect(deps.removeAccess).toHaveBeenCalledWith('http://marfa.example.com');
  });

  it('gives back the http access it was just given when it connected at https', async () => {
    const { deps } = flow();
    expect(await connect('http://marfa.example.com', deps)).toEqual({
      kind: 'connected',
      status: CONNECTED,
    });
    expect(deps.removeAccess).toHaveBeenCalledWith('http://marfa.example.com');
  });

  it('keeps http access Chrome had already given when Marfa answers at https', async () => {
    const { deps } = flow({
      hadAccess: () => Promise.resolve(true),
      begin: () => Promise.resolve({ needsAccess: MARFA }),
    });
    await connect('http://marfa.example.com', deps);
    expect(deps.removeAccess).not.toHaveBeenCalled();
  });

  it('keeps the http access for a Marfa that answers at http', async () => {
    const { deps } = flow({
      finish: () => Promise.resolve({ ...CONNECTED, origin: 'http://marfa.example.com' }),
    });
    await connect('http://marfa.example.com', deps);
    expect(deps.removeAccess).not.toHaveBeenCalled();
  });
});

describe('signInAgain', () => {
  it('approves again without asking Chrome for anything', async () => {
    const { deps } = flow();
    expect(await signInAgain(deps)).toEqual({ kind: 'connected', status: CONNECTED });
    expect(deps.requestAccess).not.toHaveBeenCalled();
    expect(deps.begin).toHaveBeenCalledWith({ purpose: 'again' });
  });
});

describe('allowTypes', () => {
  it('asks Marfa for the types with the client it holds', async () => {
    const { deps } = flow();
    expect(await allowTypes(['user.reading'], deps)).toEqual({
      kind: 'connected',
      status: CONNECTED,
    });
    expect(deps.begin).toHaveBeenCalledWith({ purpose: 'more', types: ['user.reading'] });
  });
});
