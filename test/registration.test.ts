import { describe, expect, it } from 'vitest';
import {
  Registration,
  wantsHighlighter,
  wantsOnPages,
  type RegistrationDeps,
  type Switches,
} from '../lib/registration';
import { DEFAULT_HIGHLIGHTS } from '../lib/settings';

const ON: Switches = { allSites: true, highlights: DEFAULT_HIGHLIGHTS, highlightKind: true };

function off(showOnPages: boolean, showBarOnSelection: boolean, highlightKind = true): Switches {
  return {
    ...ON,
    highlights: { ...DEFAULT_HIGHLIGHTS, showOnPages, showBarOnSelection },
    highlightKind,
  };
}

describe('when the highlighter belongs on pages', () => {
  it('runs while either switch is on', () => {
    expect(wantsOnPages(ON)).toBe(true);
    expect(wantsOnPages(off(true, false))).toBe(true);
    expect(wantsOnPages(off(false, true))).toBe(true);
    expect(wantsOnPages(off(false, false))).toBe(false);
  });

  it('has no bar to show while the Highlight kind is off', () => {
    expect(wantsOnPages(off(false, true, false))).toBe(false);
    expect(wantsOnPages(off(true, true, false))).toBe(true);
  });

  it('is registered for every page only with access to all sites', () => {
    expect(wantsHighlighter(ON)).toBe(true);
    expect(wantsHighlighter({ ...ON, allSites: false })).toBe(false);
    expect(wantsHighlighter(off(false, false))).toBe(false);
  });
});

function fakeChrome(switches: Switches, registered = false) {
  const calls: string[] = [];
  const state = { switches, registered };
  const tick = () => new Promise((resolve) => setTimeout(resolve, 1));
  const deps: RegistrationDeps = {
    switches: async () => {
      await tick();
      return state.switches;
    },
    registered: async () => {
      await tick();
      return state.registered;
    },
    register: async () => {
      await tick();
      if (state.registered) throw new Error('Duplicate script ID');
      state.registered = true;
      calls.push('register');
    },
    unregister: async () => {
      await tick();
      state.registered = false;
      calls.push('unregister');
    },
    injectOpen: async () => {
      await tick();
      calls.push('inject');
    },
  };
  return { deps, calls, state };
}

describe('keeping the registration right', () => {
  it('registers, and runs the script in the pages already open', async () => {
    const chrome = fakeChrome(ON);
    await new Registration(chrome.deps).keep();
    expect(chrome.calls).toEqual(['register', 'inject']);
  });

  it('unregisters when access to all sites goes', async () => {
    const chrome = fakeChrome({ ...ON, allSites: false }, true);
    await new Registration(chrome.deps).keep();
    expect(chrome.calls).toEqual(['unregister']);
  });

  it('unregisters when both switches go off, and registers again when one comes back', async () => {
    const chrome = fakeChrome(off(false, false), true);
    const registration = new Registration(chrome.deps);
    await registration.keep();
    chrome.state.switches = off(true, false);
    await registration.keep();
    expect(chrome.calls).toEqual(['unregister', 'register', 'inject']);
  });

  it('changes nothing when Chrome already holds what is wanted', async () => {
    const chrome = fakeChrome(ON, true);
    await new Registration(chrome.deps).keep();
    expect(chrome.calls).toEqual([]);
  });

  it('runs the script in open pages after an update, when it stays registered', async () => {
    const chrome = fakeChrome(ON, true);
    await new Registration(chrome.deps).keep({ injectOpen: true });
    expect(chrome.calls).toEqual(['inject']);
  });

  it('keeps one change at a time, so changes made together register once', async () => {
    const chrome = fakeChrome(ON);
    const registration = new Registration(chrome.deps);
    await Promise.all([registration.keep(), registration.keep(), registration.keep()]);
    expect(chrome.calls).toEqual(['register', 'inject']);
  });

  it('carries on after a failure', async () => {
    const chrome = fakeChrome(ON);
    const registration = new Registration({
      ...chrome.deps,
      register: () => Promise.reject(new Error('no')),
    });
    await expect(registration.keep()).rejects.toThrow('no');
    chrome.state.switches = off(false, false);
    chrome.state.registered = true;
    await registration.keep();
    expect(chrome.calls).toEqual(['unregister']);
  });
});
