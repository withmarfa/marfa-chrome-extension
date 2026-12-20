import { describe, expect, it } from 'vitest';
import { parseDate, parseDay } from '../lib/dates';

describe('parseDate', () => {
  it.each([
    ['2026-12-12', '2026-12-12T00:00:00.000Z'],
    ['2026-12-12T09:30', '2026-12-12T09:30:00.000Z'],
    ['2026-12-12T09:30:00Z', '2026-12-12T09:30:00.000Z'],
    ['2026-12-12T09:30:00.250+0100', '2026-12-12T08:30:00.250Z'],
    ['2026-12-12 09:30:00-05:00', '2026-12-12T14:30:00.000Z'],
    ['1765531800', '2025-12-12T09:30:00.000Z'],
    ['1765531800000', '2025-12-12T09:30:00.000Z'],
    ['Sat, 12 Dec 2026 09:30:00 GMT', '2026-12-12T09:30:00.000Z'],
    ['12 December 2026', '2026-12-12T00:00:00.000Z'],
    ['12th Dec. 2026', '2026-12-12T00:00:00.000Z'],
    ['Saturday, 12 December 2026', '2026-12-12T00:00:00.000Z'],
    ['December 12, 2026', '2026-12-12T00:00:00.000Z'],
    ['Dec 1st 2026', '2026-12-01T00:00:00.000Z'],
  ])('reads %s', (text, expected) => {
    expect(parseDate(text)).toBe(expected);
  });

  it.each([
    '',
    'garbage',
    'last Tuesday',
    '2026-02-30',
    '31 February 2026',
    '0001-01-01',
    '12345',
    'Smarch 3, 2026',
  ])('reads nothing from %s', (text) => {
    expect(parseDate(text)).toBeNull();
  });
});

describe('parseDay', () => {
  it.each([
    ['2026-12-12', '2026-12-12'],
    ['2026-12-12T00:30:00+05:30', '2026-12-12'],
    ['2026-12-12T23:30:00-08:00', '2026-12-12'],
    ['Sat, 12 Dec 2026 00:30:00 +0530', '2026-12-12'],
    ['December 12, 2026 11:45 PM PST', '2026-12-12'],
    ['1765531800', '2025-12-12'],
  ])('reads %s as %s', (text, expected) => {
    expect(parseDay(text)).toBe(expected);
  });

  it.each(['', 'garbage', '2026-02-30T10:00:00Z', '0999-12-12T10:00:00Z'])(
    'reads nothing from %s',
    (text) => {
      expect(parseDay(text)).toBeNull();
    },
  );
});
