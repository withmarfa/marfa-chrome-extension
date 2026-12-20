const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const ISO = /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/i;
const EPOCH = /^\d{10}(?:\d{3})?$/;
const DAY_MONTH_YEAR = /^(?:[a-z]+,?\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)\.?,?\s+(\d{4})/i;
const MONTH_DAY_YEAR = /^(?:[a-z]+,?\s+)?([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/i;
const RFC_2822 =
  /^(?:[a-z]{3},\s+)?\d{1,2}\s+[a-z]{3}\s+\d{4}\s+\d{2}:\d{2}(?::\d{2})?\s+(?:[+-]\d{4}|[a-z]{2,5})$/i;

function monthOf(word: string): number | null {
  const index = MONTHS.indexOf(word.slice(0, 3).toLowerCase());
  return index === -1 ? null : index;
}

function utcDay(year: number, month: number, day: number): Date | null {
  const date = new Date(0);
  date.setUTCFullYear(year, month, day);
  return date.getUTCDate() === day && date.getUTCMonth() === month ? date : null;
}

function sensible(date: Date | null): string | null {
  if (!date || Number.isNaN(date.getTime())) return null;
  const year = date.getUTCFullYear();
  return year >= 1000 && year <= 9999 ? date.toISOString() : null;
}

/**
 * A date a page states, as an ISO 8601 time in UTC, or `null` when the text isn't one. A date without a time
 * is midnight UTC. Takes ISO 8601, Unix time in seconds or milliseconds, RFC 2822, and dates written out in
 * English such as `12 December 2026` or `Dec 12, 2026`.
 */
export function parseDate(text: string): string | null {
  const value = text.trim();
  if (value === '') return null;
  if (ISO.test(value)) {
    if (value.length === 10) {
      const [year, month, day] = value.split('-').map(Number);
      return sensible(utcDay(year ?? 0, (month ?? 0) - 1, day ?? 0));
    }
    const time = value.replace(' ', 'T');
    // Without an offset, a time is read as UTC rather than the computer's own zone.
    const zoned = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(time) ? time : `${time}Z`;
    return sensible(new Date(zoned.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')));
  }
  if (EPOCH.test(value)) {
    const number = Number(value);
    return sensible(new Date(value.length === 10 ? number * 1000 : number));
  }
  if (RFC_2822.test(value)) return sensible(new Date(value));
  return writtenOut(value);
}

/** A date written out in English, such as `12 December 2026`, at midnight UTC; any time after it is left. */
function writtenOut(value: string): string | null {
  const dayFirst = DAY_MONTH_YEAR.exec(value);
  if (dayFirst) {
    const month = monthOf(dayFirst[2] ?? '');
    if (month !== null) {
      return sensible(utcDay(Number(dayFirst[3]), month, Number(dayFirst[1])));
    }
  }
  const monthFirst = MONTH_DAY_YEAR.exec(value);
  if (monthFirst) {
    const month = monthOf(monthFirst[1] ?? '');
    if (month !== null) {
      return sensible(utcDay(Number(monthFirst[3]), month, Number(monthFirst[2])));
    }
  }
  return null;
}

/**
 * The calendar date a page states, as `YYYY-MM-DD`, or `null`. A time keeps its own date, whatever its offset:
 * `2026-12-12T00:30:00+05:30` is 12 December, though it is the 11th in UTC.
 */
export function parseDay(text: string): string | null {
  const value = text.trim();
  if (ISO.test(value)) return parseDate(value.slice(0, 10))?.slice(0, 10) ?? null;
  return (writtenOut(value) ?? parseDate(value))?.slice(0, 10) ?? null;
}
