import { describe, expect, it, vi } from 'vitest';
import { PageRun, type Runnable } from '../lib/page-run';
import { DEFAULT_HIGHLIGHTS } from '../lib/settings';

const ON_PAGE = { highlights: DEFAULT_HIGHLIGHTS, highlightKind: true };

function runs() {
  const made: Record<keyof Runnable, ReturnType<typeof vi.fn>>[] = [];
  const make = () => {
    const one = {
      start: vi.fn(() => Promise.resolve()),
      refresh: vi.fn(),
      navigated: vi.fn(),
      settingsChanged: vi.fn(),
      stop: vi.fn(),
    };
    made.push(one);
    return one;
  };
  return { made, make };
}

describe('running the highlighter in a page', () => {
  it('starts at once in a tab that isn’t Incognito, and reads again when asked', () => {
    const { made, make } = runs();
    const run = new PageRun(make, false);
    expect(made).toHaveLength(1);
    expect(made[0]?.start).toHaveBeenCalledTimes(1);
    run.asked();
    run.navigated();
    expect(made).toHaveLength(1);
    expect(made[0]?.refresh).toHaveBeenCalledTimes(1);
    expect(made[0]?.navigated).toHaveBeenCalledTimes(1);
  });

  it('does nothing in an Incognito tab until the owner’s gesture asks', () => {
    const { made, make } = runs();
    const run = new PageRun(make, true);
    run.settingsChanged(ON_PAGE);
    run.navigated();
    expect(made).toHaveLength(0);
    run.asked();
    expect(made).toHaveLength(1);
    expect(made[0]?.start).toHaveBeenCalledTimes(1);
  });

  it('stops in an Incognito tab once it moves in place, until asked again', () => {
    const { made, make } = runs();
    const run = new PageRun(make, true);
    run.asked();
    run.navigated();
    expect(made[0]?.stop).toHaveBeenCalledTimes(1);
    expect(made[0]?.navigated).not.toHaveBeenCalled();
    run.settingsChanged(ON_PAGE);
    expect(made[0]?.settingsChanged).not.toHaveBeenCalled();
    run.asked();
    expect(made).toHaveLength(2);
  });
});
