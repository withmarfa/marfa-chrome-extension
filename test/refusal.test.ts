import { describe, expect, it } from 'vitest';
import { AskError } from '../lib/messages';
import { highlightFoot, readRefusal, signedOutFoot } from '../lib/refusal';

function refused(problem: ConstructorParameters<typeof AskError>[0], signedOut = false) {
  return readRefusal(new AskError(problem, signedOut));
}

describe('reading a refusal', () => {
  it('offers Try Again when Marfa can’t be reached, keeping the form', () => {
    expect(refused({ kind: 'unreachable', origin: 'https://marfa.example' })).toEqual({
      kind: 'foot',
      words: 'Can’t connect to your Marfa',
      action: 'try-again',
    });
  });

  it('asks who is signed in when the sign-in is gone', () => {
    expect(refused(null, true)).toEqual({ kind: 'signed-out' });
  });

  it('names the field the mapping can’t fill and points to Settings', () => {
    expect(refused({ kind: 'missing-field', field: 'Title' })).toEqual({
      kind: 'foot',
      words: 'Can’t save without Title',
      action: 'settings',
    });
  });

  it('points to Settings when there is no type, or it isn’t allowed', () => {
    expect(refused({ kind: 'no-type' })).toMatchObject({ action: 'settings' });
    expect(refused({ kind: 'not-allowed', type: 'core.bookmark' })).toMatchObject({
      action: 'settings',
    });
  });

  it('reads an item deleted elsewhere as gone', () => {
    expect(refused({ kind: 'gone' })).toEqual({ kind: 'gone' });
  });

  it('offers Try Again for a conflict the worker gave up on', () => {
    expect(refused({ kind: 'conflict' })).toEqual({
      kind: 'foot',
      words: 'This page kept changing in your Marfa',
      action: 'try-again',
    });
  });

  it('offers Try Again for anything else, a worker that didn’t answer included', () => {
    const fallback = { kind: 'foot', words: 'Your Marfa didn’t save this', action: 'try-again' };
    expect(refused({ kind: 'not-saved', code: 'bad_request' })).toEqual(fallback);
    expect(refused(null)).toEqual(fallback);
    expect(readRefusal(new Error('Could not establish connection'))).toEqual(fallback);
  });
});

describe('the foot when signed out', () => {
  it('offers Sign In Again when the sign-in lapsed', () => {
    expect(signedOutFoot('lapsed')).toEqual({
      kind: 'foot',
      words: 'Your sign-in to Marfa ended',
      action: 'sign-in-again',
    });
  });

  it('offers Connect when nothing is connected', () => {
    expect(signedOutFoot('none')).toEqual({
      kind: 'foot',
      words: 'Not connected to a Marfa',
      action: 'connect',
    });
  });
});

describe('the foot when Save saved the page but not its highlight', () => {
  it('says so, and offers what fixes the reason', () => {
    const words = 'The highlight wasn’t saved';
    expect(highlightFoot({ kind: 'unreachable', origin: 'https://marfa.example' })).toEqual({
      kind: 'foot',
      words,
      action: 'try-again',
    });
    expect(highlightFoot({ kind: 'not-allowed', type: 'core.highlight' })).toMatchObject({
      words,
      action: 'settings',
    });
    expect(highlightFoot({ kind: 'gone' })).toMatchObject({ words, action: 'try-again' });
    expect(highlightFoot(null)).toMatchObject({ words, action: 'try-again' });
  });
});
