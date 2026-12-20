import { describe, expect, it } from 'vitest';
import { wordsFor } from '../lib/problems';

describe('wordsFor', () => {
  it('names the address as the owner reads it', () => {
    expect(wordsFor({ kind: 'not-marfa', origin: 'https://example.com' })).toBe(
      'example.com isn’t a Marfa. Check the address and try again.',
    );
    expect(wordsFor({ kind: 'unreachable', origin: 'http://localhost:8600' })).toBe(
      'Can’t reach localhost:8600. Check the address and your connection, then try again.',
    );
    expect(wordsFor({ kind: 'access-refused', origin: 'https://marfa.example.com' })).toBe(
      'To connect, allow Marfa for Chrome to reach marfa.example.com.',
    );
  });

  it('has words for every problem', () => {
    for (const kind of ['empty', 'invalid', 'canceled', 'denied'] as const) {
      expect(wordsFor({ kind })).toMatch(/\.$/);
    }
  });
});
