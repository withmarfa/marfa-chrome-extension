import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { iconPath, iconState, TabIcons, type IconState, type TabIconDeps } from '../lib/icon';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const PAGE = 'https://example.com/story';

function at(url: string | undefined, incognito = false) {
  return { url, incognito };
}

function icons(change: Partial<TabIconDeps> = {}) {
  const deps = {
    setIcon: vi.fn<TabIconDeps['setIcon']>(() => Promise.resolve()),
    mayLookUp: vi.fn(() => Promise.resolve(true)),
    lookUp: vi.fn<TabIconDeps['lookUp']>(() => Promise.resolve('saved')),
    delayMs: 100,
    ...change,
  };
  return { deps, tabs: new TabIcons(deps) };
}

describe('the toolbar icon', () => {
  it('shows the tick only for a page that is saved', () => {
    expect(iconState({ state: 'saved' })).toBe('saved');
    expect(iconState({ state: 'binned' })).toBe('ready');
    expect(iconState({ state: 'ready' })).toBe('ready');
    expect(iconPath('saved')['16']).toBe('/icon/saved/16.png');
    expect(iconPath('ready')['128']).toBe('/icon/128.png');
  });

  it('looks a page up once it has stayed loaded a moment, and only once for its address', async () => {
    const { deps, tabs } = icons();
    tabs.visit(1, at(PAGE));
    tabs.visit(1, at(PAGE));
    expect(deps.lookUp).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    expect(deps.lookUp).toHaveBeenCalledTimes(1);
    expect(deps.setIcon).toHaveBeenCalledWith(1, 'saved');
    tabs.visit(1, at(PAGE));
    await vi.advanceTimersByTimeAsync(100);
    expect(deps.lookUp).toHaveBeenCalledTimes(1);
  });

  it('never looks up without access to all sites, or a page it can’t read', async () => {
    const { deps, tabs } = icons({ mayLookUp: vi.fn(() => Promise.resolve(false)) });
    tabs.visit(1, at(PAGE));
    tabs.visit(2, at('chrome://settings'));
    tabs.visit(3, at(undefined));
    await vi.advanceTimersByTimeAsync(100);
    expect(deps.lookUp).not.toHaveBeenCalled();
    expect(deps.setIcon).not.toHaveBeenCalled();
  });

  it('never looks up a page in an Incognito tab unasked', async () => {
    const { deps, tabs } = icons();
    tabs.visit(1, at(PAGE, true));
    await vi.advanceTimersByTimeAsync(100);
    expect(deps.mayLookUp).not.toHaveBeenCalled();
    expect(deps.lookUp).not.toHaveBeenCalled();
  });

  it('clears the tick when the tab navigates, and drops an answer for the page it left', async () => {
    let answer!: (state: IconState) => void;
    const { deps, tabs } = icons({
      lookUp: vi.fn(() => new Promise<IconState>((resolve) => (answer = resolve))),
    });
    await tabs.show(1, PAGE, 'saved');
    await tabs.navigated(1);
    expect(deps.setIcon).toHaveBeenLastCalledWith(1, 'ready');
    tabs.visit(1, at(`${PAGE}/next`));
    await vi.advanceTimersByTimeAsync(100);
    await tabs.navigated(1);
    answer('saved');
    await vi.advanceTimersByTimeAsync(0);
    expect(deps.setIcon).toHaveBeenLastCalledWith(1, 'ready');
  });

  it('clears the tick on every navigation, also one the worker didn’t see the tick for', async () => {
    const { deps, tabs } = icons();
    await tabs.navigated(1);
    expect(deps.setIcon).toHaveBeenCalledWith(1, 'ready');
  });

  it('keeps the icon plain when the lookup fails', async () => {
    const { deps, tabs } = icons({ lookUp: vi.fn(() => Promise.reject(new Error('unreachable'))) });
    tabs.visit(1, at(PAGE));
    await vi.advanceTimersByTimeAsync(100);
    expect(deps.setIcon).not.toHaveBeenCalled();
  });
});
