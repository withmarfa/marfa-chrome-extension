import { describe, expect, it } from 'vitest';
import { FIRST_SCOPES, scopeWithTypes } from '../lib/scopes';

describe('scopes', () => {
  it('asks first for what saving and highlighting need, and a refresh token', () => {
    expect(FIRST_SCOPES).toContain('offline_access');
    expect(FIRST_SCOPES).toContain('core.bookmark:write');
    expect(FIRST_SCOPES).toContain('core.highlight:write');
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
});
