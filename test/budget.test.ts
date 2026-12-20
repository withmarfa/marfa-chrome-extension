import { describe, expect, it } from 'vitest';
import { RetryBudget } from '../lib/budget';

function clock() {
  const at = { now: 0 };
  return { at, now: () => at.now };
}

describe('the budget for painting again on a changing page', () => {
  it('allows a burst, then one pass each few seconds', () => {
    const time = clock();
    const budget = new RetryBudget({ burst: 3, everyMs: 4_000, fruitless: 30, now: time.now });
    expect([budget.take(), budget.take(), budget.take(), budget.take()]).toEqual([
      true,
      true,
      true,
      false,
    ]);
    time.at.now = 3_999;
    expect(budget.take()).toBe(false);
    time.at.now = 4_000;
    expect(budget.take()).toBe(true);
    expect(budget.take()).toBe(false);
  });

  it('never saves up more than the burst', () => {
    const time = clock();
    const budget = new RetryBudget({ burst: 2, everyMs: 1_000, fruitless: 30, now: time.now });
    time.at.now = 60_000;
    expect([budget.take(), budget.take(), budget.take()]).toEqual([true, true, false]);
  });

  it('stops looking for highlights the page doesn’t have after enough passes find nothing', () => {
    const time = clock();
    const budget = new RetryBudget({ burst: 100, everyMs: 1, fruitless: 3, now: time.now });
    budget.foundNothing();
    budget.foundNothing();
    expect(budget.searching).toBe(true);
    budget.foundNothing();
    expect(budget.searching).toBe(false);
  });

  it('starts again when the page’s highlights are read again', () => {
    const time = clock();
    const budget = new RetryBudget({ burst: 1, everyMs: 4_000, fruitless: 1, now: time.now });
    budget.take();
    budget.foundNothing();
    budget.reset();
    expect(budget.searching).toBe(true);
    expect(budget.take()).toBe(true);
  });
});
