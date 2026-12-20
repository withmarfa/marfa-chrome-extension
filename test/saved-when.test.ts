import { describe, expect, it } from 'vitest';
import { savedWhen } from '../lib/saved-when';

const NOW = new Date(2026, 11, 20, 15, 30);

function ago(minutes: number): Date {
  return new Date(NOW.getTime() - minutes * 60_000);
}

describe('when a page was saved', () => {
  it('says just now for the first minute, and for a clock that runs ahead', () => {
    expect(savedWhen(NOW, NOW)).toBe('Saved just now');
    expect(savedWhen(ago(0.9), NOW)).toBe('Saved just now');
    expect(savedWhen(ago(-5), NOW)).toBe('Saved just now');
  });

  it('counts minutes for the first hour', () => {
    expect(savedWhen(ago(1), NOW)).toBe('Saved 1 minute ago');
    expect(savedWhen(ago(59.5), NOW)).toBe('Saved 59 minutes ago');
  });

  it('counts hours for the rest of the day', () => {
    expect(savedWhen(ago(60), NOW)).toBe('Saved 1 hour ago');
    expect(savedWhen(new Date(2026, 11, 20, 0, 5), NOW)).toBe('Saved 15 hours ago');
  });

  it('keeps counting hours just past midnight, then says yesterday', () => {
    const late = new Date(2026, 11, 21, 0, 30);
    expect(savedWhen(new Date(2026, 11, 20, 23, 0), late)).toBe('Saved 1 hour ago');
    expect(savedWhen(new Date(2026, 11, 20, 21, 0), late)).toBe('Saved yesterday');
    expect(savedWhen(new Date(2026, 11, 19, 23, 59), NOW)).toBe('Saved yesterday');
    expect(savedWhen(new Date(2026, 11, 19, 0, 1), NOW)).toBe('Saved yesterday');
  });

  it('names the weekday within the week', () => {
    expect(savedWhen(new Date(2026, 11, 18, 9, 0), NOW)).toBe('Saved on Friday');
    expect(savedWhen(new Date(2026, 11, 14, 9, 0), NOW)).toBe('Saved on Monday');
  });

  it('names the date after that, with the year when it is another', () => {
    expect(savedWhen(new Date(2026, 11, 13, 9, 0), NOW)).toBe('Saved on December 13');
    expect(savedWhen(new Date(2026, 0, 2, 9, 0), NOW)).toBe('Saved on January 2');
    expect(savedWhen(new Date(2025, 11, 30, 9, 0), NOW)).toBe('Saved on December 30, 2025');
  });

  it('says only Saved when the time does not read', () => {
    expect(savedWhen(new Date(Number.NaN), NOW)).toBe('Saved');
  });
});
