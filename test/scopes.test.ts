import { describe, expect, it } from 'vitest';
import { canWrite, FIRST_SCOPES, scopeWithTypes } from '../lib/scopes';

describe('scopes', () => {
  it('asks first for what saving and highlighting need, and a refresh token', () => {
    expect(FIRST_SCOPES).toContain('offline_access');
    expect(FIRST_SCOPES).toContain('core.bookmark:write');
    expect(FIRST_SCOPES).toContain('core.highlight:write');
    expect(FIRST_SCOPES).toContain('core.collection:write');
    expect(FIRST_SCOPES.filter((scope) => scope.startsWith('content'))).toEqual([]);
  });

  it('adds a type to what is granted, once', () => {
    expect(
      scopeWithTypes('core.bookmark:write offline_access', ['user.reading', 'user.reading']),
    ).toBe('core.bookmark:write offline_access user.reading:write');
  });

  it('refuses something that is not a type ID', () => {
    expect(() => scopeWithTypes('', ['user.reading:write'])).toThrow(TypeError);
    expect(() => scopeWithTypes('', ['reading'])).toThrow(TypeError);
  });

  it.each([
    ['core.bookmark:write', 'core.bookmark', true],
    ['core.bookmark:write', 'core.bookmark.clip', false],
    ['core.bookmark:read', 'core.bookmark', false],
    ['core.media.*:write', 'core.media', true],
    ['core.media.*:write', 'core.media.article', true],
    ['core.media.*:write core.media.article:read', 'core.media.article', false],
    ['core.*:read core.media.*:write', 'core.media.article', true],
    ['core.*:write core.media.*:read', 'core.media.article', false],
    ['*:write', 'user.reading', true],
    ['*:write', 'app.acme.note', false],
    ['app.acme.*:write', 'app.acme.note', true],
    ['content:write', 'user.reading', true],
    ['content:write', 'system.device', false],
    ['content:write', 'app.acme.note', false],
    ['content:read', 'user.reading', false],
    ['offline_access', 'user.reading', false],
  ])('with %s, can write %s: %s', (scope, type, expected) => {
    expect(canWrite(scope, type)).toBe(expected);
  });
});
