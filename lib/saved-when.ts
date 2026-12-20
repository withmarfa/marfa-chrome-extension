const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function daysBetween(earlier: Date, later: Date): number {
  return Math.round((startOfDay(later) - startOfDay(earlier)) / (24 * HOUR));
}

function count(amount: number, unit: string): string {
  return `${String(amount)} ${unit}${amount === 1 ? '' : 's'}`;
}

/**
 * The foot's words for when a page was saved, in the computer's time zone: minutes within the hour, hours within the
 * last 24 that are today or a few past midnight, then yesterday, the weekday within the week, and the date.
 */
export function savedWhen(at: Date, now: Date): string {
  const elapsed = now.getTime() - at.getTime();
  if (Number.isNaN(elapsed)) return 'Saved';
  if (elapsed < MINUTE) return 'Saved just now';
  if (elapsed < HOUR) return `Saved ${count(Math.floor(elapsed / MINUTE), 'minute')} ago`;
  const days = daysBetween(at, now);
  if (days === 0 || (days === 1 && elapsed < 3 * HOUR)) {
    return `Saved ${count(Math.floor(elapsed / HOUR), 'hour')} ago`;
  }
  if (days === 1) return 'Saved yesterday';
  if (days < 7) return `Saved on ${at.toLocaleDateString('en-US', { weekday: 'long' })}`;
  const sameYear = at.getFullYear() === now.getFullYear();
  const date = at.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
  return `Saved on ${date}`;
}
