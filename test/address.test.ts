import { describe, expect, it } from 'vitest';
import { covers, parseAddress, shownAddress } from '../lib/address';

describe('parseAddress', () => {
  it.each([
    ['marfa.castell.studio', 'https://marfa.castell.studio'],
    ['  Marfa.Example.com/  ', 'https://marfa.example.com'],
    ['https://marfa.example.com/items/123?x=1#top', 'https://marfa.example.com'],
    ['marfa.example.com:8443', 'https://marfa.example.com:8443'],
    ['http://192.168.1.20:8600', 'http://192.168.1.20:8600'],
    ['localhost:8600', 'http://localhost:8600'],
    ['127.0.0.1:8600', 'http://127.0.0.1:8600'],
    ['aic-host', 'https://aic-host'],
    ['bücher.example', 'https://xn--bcher-kva.example'],
  ])('reads %j as %s', (typed, origin) => {
    expect(parseAddress(typed)).toMatchObject({ origin });
  });

  it.each([
    ['', 'empty'],
    ['   ', 'empty'],
    ['not an address', 'invalid'],
    ['ftp://marfa.example.com', 'invalid'],
    ['https://owner:secret@marfa.example.com', 'invalid'],
    ['https://', 'invalid'],
  ])('refuses %j as %s', (typed, problem) => {
    expect(parseAddress(typed)).toEqual({ problem });
  });
});

describe('shownAddress', () => {
  it('shows the host, and the scheme only for plain http off this computer', () => {
    expect(shownAddress('https://marfa.example.com')).toBe('marfa.example.com');
    expect(shownAddress('http://localhost:8600')).toBe('localhost:8600');
    expect(shownAddress('http://192.168.1.20:8600')).toBe('http://192.168.1.20:8600');
  });
});

describe('covers', () => {
  it.each([
    ['https://marfa.example.com', 'https://marfa.example.com', true],
    ['https://marfa.example.com', 'https://marfa.example.com:8443', true],
    ['https://marfa.example.com:8443', 'https://marfa.example.com', false],
    ['http://marfa.example.com', 'https://marfa.example.com', false],
    ['https://marfa.example.com', 'https://marfa.example.community', false],
  ])('access to %s gives access to %s: %s', (origin, other, covered) => {
    expect(covers(origin, other)).toBe(covered);
  });
});
