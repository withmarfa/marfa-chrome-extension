import { createClient } from '@withmarfa/client';
import { describe, expect, it } from 'vitest';
import { marfaOver } from '../lib/marfa';
import { SignedOutError } from '../lib/session';
import { fakeFetch, json, MARFA } from './fakes';

const client = createClient({
  baseUrl: MARFA,
  credential: 'token',
  fetch: fakeFetch(() => json({ error: { code: 'unauthorized', message: 'No.' } }, 401)).fetch,
});

describe('marfaOver', () => {
  it('reads a 401 that Session kept the sign-in after as unreachable', async () => {
    const marfa = marfaOver(MARFA, (use) => use(client));
    await expect(marfa.send((each) => each.GET('/tags'))).rejects.toMatchObject({
      problem: { kind: 'unreachable', origin: MARFA },
    });
  });

  it('passes on the lapsed sign-in when Session lapsed it', async () => {
    const marfa = marfaOver(MARFA, () => Promise.reject(new SignedOutError(true)));
    await expect(marfa.send((each) => each.GET('/tags'))).rejects.toThrow(SignedOutError);
  });
});
