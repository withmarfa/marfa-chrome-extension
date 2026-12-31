// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Highlighter, type HighlighterDeps } from '../lib/highlighter';
import type { Highlight } from '../lib/highlights';
import { AskError, type Request } from '../lib/messages';
import { OnPage, type BarActions, type CardActions } from '../lib/on-page';
import type { RangeSet } from '../lib/painter';
import { PROBLEM_MS } from '../lib/pill';
import type { Color, OnPageSettings } from '../lib/settings';

const WORDS = 'The hard part is not the trains. It is the paperwork between them.';
const PAPERWORK = 'the paperwork';

class FakeSet implements RangeSet {
  readonly ranges = new Set<Range>();
  add(range: Range) {
    this.ranges.add(range);
  }
  delete(range: Range) {
    return this.ranges.delete(range);
  }
  get size() {
    return this.ranges.size;
  }
}

/** What the tests reach that the page reaches only through trusted events. */
interface Inside {
  pressed(): void;
  offerBar(): void;
  openCard(id: string, line: DOMRect, x: number, focusNote: boolean): void;
  closeCard(): void;
  pageHidden(): void;
  pageShown(event: Pick<PageTransitionEvent, 'persisted'>): void;
}

interface Waiting {
  request: Request;
  resolve: (answer: unknown) => void;
  reject: (error: unknown) => void;
}

const UNREACHABLE = new AskError({ kind: 'unreachable', origin: 'https://marfa.test' }, false);
const RECT = { left: 10, top: 20, right: 110, bottom: 36, width: 100, height: 16, x: 10, y: 20 };

function highlight(id: string, exact: string, more: Partial<Highlight> = {}): Highlight {
  const start = WORDS.indexOf(exact);
  return {
    id,
    version: 1,
    text: exact,
    note: '',
    color: 'yellow',
    anchor: { exact, prefix: '', suffix: '', start: start < 0 ? 0 : start },
    createdAt: '2026-12-20T10:00:00.000Z',
    ...more,
  };
}

function settings(more: Partial<OnPageSettings['highlights']> = {}): OnPageSettings {
  return {
    highlights: {
      showOnPages: true,
      showBarOnSelection: true,
      defaultColor: 'yellow',
      ...more,
    },
    highlightKind: true,
  };
}

let waiting: Waiting[];
let said: string[][];
let registry: Map<string, unknown>;
let hidden: boolean;
let made: number;
let running: Highlighter[];

function sent(kind: Request['kind']): Request[] {
  return waiting.filter((each) => each.request.kind === kind).map((each) => each.request);
}

/** Answers the oldest request of `kind` still waiting. */
async function answer(kind: Request['kind'], value: unknown): Promise<void> {
  const index = waiting.findIndex((each) => each.request.kind === kind);
  const found = waiting[index];
  if (found === undefined) throw new Error(`no ${kind} waiting`);
  waiting.splice(index, 1);
  if (value instanceof Error) found.reject(value);
  else found.resolve(value);
  await vi.advanceTimersByTimeAsync(0);
}

function highlighter() {
  const deps: HighlighterDeps = {
    doc: document,
    ask: (request) =>
      new Promise((resolve, reject) => {
        waiting.push({ request, resolve: resolve as (answer: unknown) => void, reject });
      }),
    newId: () => `made-${String(++made)}`,
    painter: { registry, newSet: () => new FakeSet() },
    now: () => Date.now(),
    alive: () => true,
    sayOnPage: (...words) => said.push(words),
  };
  const made_ = new Highlighter(deps);
  running.push(made_);
  return { highlighter: made_, inside: made_ as unknown as Inside };
}

function painted(): number {
  let count = 0;
  for (const set of registry.values()) count += (set as FakeSet).size;
  return count;
}

function select(exact: string): void {
  const text = document.querySelector('p')?.firstChild;
  if (text === null || text === undefined) throw new Error('no text');
  const range = document.createRange();
  const start = WORDS.indexOf(exact);
  range.setStart(text, start);
  range.setEnd(text, start + exact.length);
  const selection = document.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

/** Starts the highlighter on a saved page that holds `highlights`. */
async function started(highlights: Highlight[] = [], onPage = settings()) {
  const made_ = highlighter();
  void made_.highlighter.start();
  await vi.advanceTimersByTimeAsync(0);
  await answer('page-highlights', { settings: onPage, saved: true, highlights });
  return made_;
}

/** The owner selects `exact` and the bar offers its actions. */
function barFor(inside: Inside, exact: string): BarActions {
  const showBar = vi.spyOn(OnPage.prototype, 'showBar');
  inside.pressed();
  select(exact);
  inside.offerBar();
  const actions = showBar.mock.calls.at(-1)?.[2];
  showBar.mockRestore();
  if (actions === undefined) throw new Error('no bar');
  return actions;
}

function cardFor(inside: Inside, id: string): CardActions {
  const openCard = vi.spyOn(OnPage.prototype, 'openCard');
  inside.openCard(id, RECT as DOMRect, RECT.left, false);
  const actions = openCard.mock.calls.at(-1)?.[3];
  openCard.mockRestore();
  if (actions === undefined) throw new Error('no card');
  return actions;
}

function answered(id: string, color: Color = 'yellow'): Highlight {
  return highlight(id, PAPERWORK, { color });
}

beforeEach(() => {
  vi.useFakeTimers();
  waiting = [];
  said = [];
  registry = new Map();
  hidden = false;
  made = 0;
  running = [];
  document.head.innerHTML = '<link rel="canonical" href="/story">';
  document.body.innerHTML = `<p>${WORDS}</p>`;
  history.replaceState(null, '', '/story');
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => (hidden ? 'hidden' : 'visible'),
  });
  Range.prototype.getClientRects = () => [RECT] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => RECT as DOMRect;
  HTMLElement.prototype.showPopover = () => undefined;
  HTMLElement.prototype.hidePopover = () => undefined;
});

afterEach(() => {
  for (const each of running) each.stop();
  vi.useRealTimers();
  document.adoptedStyleSheets = [];
  document.documentElement.querySelector('marfa-for-chrome')?.remove();
});

describe('the bar', () => {
  it('makes one highlight from a double press on a color', async () => {
    const { inside } = await started();
    const bar = barFor(inside, PAPERWORK);
    bar.color('blue');
    bar.color('blue');
    bar.color('green');
    await vi.advanceTimersByTimeAsync(0);
    expect(sent('add-highlight')).toHaveLength(1);
  });

  it('isn’t offered for a selection the page made, only one made during the owner’s press', async () => {
    const showBar = vi.spyOn(OnPage.prototype, 'showBar');
    const { inside } = await started();
    select(PAPERWORK);
    inside.offerBar();
    expect(showBar).not.toHaveBeenCalled();
    inside.pressed();
    inside.offerBar();
    expect(showBar).not.toHaveBeenCalled();
    inside.pressed();
    select('the trains');
    inside.offerBar();
    expect(showBar).toHaveBeenCalledTimes(1);
    showBar.mockRestore();
  });

  it('opens the card for Add Note while highlights aren’t shown on pages', async () => {
    const openCard = vi.spyOn(OnPage.prototype, 'openCard');
    const { inside } = await started([], settings({ showOnPages: false }));
    barFor(inside, PAPERWORK).note();
    await vi.advanceTimersByTimeAsync(0);
    await answer('add-highlight', answered('made-1'));
    expect(openCard).toHaveBeenCalledTimes(1);
    expect(openCard.mock.calls[0]?.[0]).toBe('made-1');
    openCard.mockRestore();
  });
});

describe('the card', () => {
  it('waits for the highlight to be made before deleting it, and keeps it on the page', async () => {
    const { inside } = await started();
    barFor(inside, PAPERWORK).color('yellow');
    await vi.advanceTimersByTimeAsync(0);
    cardFor(inside, 'made-1').delete();
    cardFor(inside, 'made-1').color('pink');
    await vi.advanceTimersByTimeAsync(0);
    expect(sent('delete-highlight')).toHaveLength(0);
    expect(sent('change-highlight')).toHaveLength(0);
    await answer('add-highlight', answered('made-1'));
    expect(sent('delete-highlight')).toHaveLength(1);
    expect(painted()).toBe(1);
  });

  it('keeps taking the note after a delete fails', async () => {
    const { inside } = await started([highlight('h1', PAPERWORK)]);
    const card = cardFor(inside, 'h1');
    card.delete();
    await vi.advanceTimersByTimeAsync(0);
    await answer('delete-highlight', UNREACHABLE);
    card.note('Still here');
    await vi.advanceTimersByTimeAsync(600);
    expect(sent('change-highlight')).toEqual([
      { kind: 'change-highlight', id: 'h1', change: { field: 'note', note: 'Still here' } },
    ]);
  });
});

describe('moving to another page', () => {
  it('sends a note still waiting before it forgets the page', async () => {
    const { highlighter: page, inside } = await started([highlight('h1', PAPERWORK)]);
    cardFor(inside, 'h1').note('Written just before');
    history.pushState(null, '', '/elsewhere');
    page.navigated();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent('change-highlight')).toEqual([
      {
        kind: 'change-highlight',
        id: 'h1',
        change: { field: 'note', note: 'Written just before' },
      },
    ]);
  });

  it('paints nothing from the page it left', async () => {
    const { highlighter: page } = highlighter();
    void page.start();
    await vi.advanceTimersByTimeAsync(0);
    hidden = true;
    history.pushState(null, '', '/elsewhere');
    page.navigated();
    await answer('page-highlights', {
      settings: settings(),
      saved: true,
      highlights: [highlight('h1', PAPERWORK)],
    });
    expect(painted()).toBe(0);
  });

  it('reads the page again when its canonical link changes as it renders, after other changes', async () => {
    const { highlighter: page } = await started();
    history.pushState(null, '', '/elsewhere');
    page.navigated();
    await answer('page-highlights', {
      settings: settings(),
      saved: true,
      highlights: [highlight('h1', PAPERWORK)],
    });
    document.body.append(Object.assign(document.createElement('p'), { textContent: 'A pill' }));
    await vi.advanceTimersByTimeAsync(300);
    expect(sent('page-highlights')).toHaveLength(0);
    document.body.innerHTML = `<p>${WORDS}</p>`;
    document.querySelector('link')?.setAttribute('href', '/elsewhere');
    await vi.advanceTimersByTimeAsync(300);
    await answer('page-highlights', {
      settings: settings(),
      saved: true,
      highlights: [highlight('h2', 'the trains')],
    });
    expect(painted()).toBe(1);
  });

  it('reads the page again when only its canonical link changes', async () => {
    const { highlighter: page } = await started();
    history.pushState(null, '', '/elsewhere');
    page.navigated();
    await answer('page-highlights', { settings: settings(), saved: false });
    document.querySelector('link')?.setAttribute('href', '/elsewhere');
    await vi.advanceTimersByTimeAsync(300);
    expect(sent('page-highlights')).toHaveLength(1);
  });

  it('stops watching the canonical link a while after moving', async () => {
    const { highlighter: page } = await started();
    history.pushState(null, '', '/elsewhere');
    page.navigated();
    await answer('page-highlights', { settings: settings(), saved: false });
    await vi.advanceTimersByTimeAsync(11_000);
    document.querySelector('link')?.setAttribute('href', '/elsewhere');
    document.body.append(Object.assign(document.createElement('p'), { textContent: 'Late' }));
    await vi.advanceTimersByTimeAsync(300);
    expect(sent('page-highlights')).toHaveLength(0);
  });
});

describe('a write that lands or fails once its card has closed', () => {
  const WHY = 'Can’t connect to your Marfa.';
  type Page = Awaited<ReturnType<typeof started>>;
  const move = ({ highlighter: page }: Page) => {
    history.pushState(null, '', '/elsewhere');
    page.navigated();
  };

  it.each([
    [
      'closed',
      ({ inside }: Page) => {
        inside.closeCard();
      },
    ],
    ['closed by a move in place', move],
    [
      'closed as the highlighter stops, as in Incognito',
      ({ highlighter: page }: Page) => {
        page.stop();
      },
    ],
  ])('says a note may not have been saved, with the card %s', async (_, close) => {
    const page = await started([highlight('h1', PAPERWORK)]);
    cardFor(page.inside, 'h1').note('Read by the sea');
    close(page);
    await vi.advanceTimersByTimeAsync(0);
    await answer('change-highlight', UNREACHABLE);
    expect(said).toEqual([['The highlight’s note may not have been saved', WHY]]);
  });

  it.each([
    ['Marfa refuses the note', new AskError(null, false), 'Your Marfa didn’t save this.'],
    [
      'the sign-in has ended',
      new AskError(null, true),
      'Sign in to your Marfa again from the toolbar button.',
    ],
    ['Chrome stops the worker', new Error('message channel closed'), 'Your Marfa didn’t answer.'],
  ])('says why when %s', async (_, error, why) => {
    const { inside } = await started([highlight('h1', PAPERWORK)]);
    cardFor(inside, 'h1').note('Read by the sea');
    inside.closeCard();
    await vi.advanceTimersByTimeAsync(0);
    await answer('change-highlight', error);
    expect(said).toEqual([['The highlight’s note may not have been saved', why]]);
  });

  it('says a color, then a delete, may not have been made, and nothing while the card is open', async () => {
    const page = await started([highlight('h1', PAPERWORK)]);
    const card = cardFor(page.inside, 'h1');
    card.color('pink');
    await vi.advanceTimersByTimeAsync(0);
    await answer('change-highlight', UNREACHABLE);
    expect(said).toEqual([]);
    card.color('pink');
    card.delete();
    move(page);
    await vi.advanceTimersByTimeAsync(0);
    await answer('change-highlight', UNREACHABLE);
    await vi.advanceTimersByTimeAsync(PROBLEM_MS);
    await answer('delete-highlight', UNREACHABLE);
    expect(said).toEqual([
      ['The highlight’s color may not have been changed', WHY],
      ['The highlight may not have been deleted', WHY],
    ]);
  });

  it('speaks for both when a second fails while the first still shows', async () => {
    const { inside } = await started([highlight('h1', PAPERWORK)]);
    const card = cardFor(inside, 'h1');
    card.color('pink');
    card.note('Read by the sea');
    inside.closeCard();
    await vi.advanceTimersByTimeAsync(0);
    await answer('change-highlight', UNREACHABLE);
    await vi.advanceTimersByTimeAsync(0);
    await answer('change-highlight', UNREACHABLE);
    expect(said).toHaveLength(2);
    expect(said[1]).toEqual(['Changes to your highlights may not have been saved', WHY]);
  });

  it('speaks of a new highlight once, and drops the note written on it', async () => {
    const page = await started();
    barFor(page.inside, PAPERWORK).color('blue');
    await vi.advanceTimersByTimeAsync(0);
    cardFor(page.inside, 'made-1').note('Read by the sea');
    move(page);
    await answer('add-highlight', new AskError(null, false));
    expect(said).toEqual([
      ['The highlight may not have been saved', 'Your Marfa didn’t save this.'],
    ]);
    expect(sent('change-highlight')).toEqual([]);
  });

  it('says nothing of a note on a highlight just deleted, or of a delete Marfa had already made', async () => {
    const page = await started([highlight('h1', PAPERWORK)]);
    const card = cardFor(page.inside, 'h1');
    card.delete();
    card.note('Too late');
    move(page);
    await vi.advanceTimersByTimeAsync(0);
    await answer('delete-highlight', new AskError({ kind: 'gone' }, false));
    expect(sent('change-highlight')).toEqual([]);
    expect(said).toEqual([]);
  });

  it('doesn’t look the next page up when the answer shows a change made elsewhere', async () => {
    const page = await started([highlight('h1', PAPERWORK)]);
    cardFor(page.inside, 'h1').color('pink');
    await vi.advanceTimersByTimeAsync(0);
    page.highlighter.stop();
    await answer('change-highlight', { version: 5, type: 'core.highlight' });
    expect(sent('page-highlights')).toEqual([]);
  });
});

describe('back from Chrome’s back/forward cache, which drops the answers a page waits for', () => {
  const back = async ({ inside }: { inside: Inside }, persisted = true) => {
    inside.pageHidden();
    // Chrome fires this before `pageshow`.
    document.dispatchEvent(new Event('visibilitychange'));
    inside.pageShown({ persisted });
    await vi.advanceTimersByTimeAsync(0);
  };
  const noteOn = async ({ inside }: { inside: Inside }, note: string) => {
    cardFor(inside, 'h1').note(note);
    inside.closeCard();
    await vi.advanceTimersByTimeAsync(0);
  };

  it('speaks of the note left unanswered and sends the next note', async () => {
    const page = await started([highlight('h1', PAPERWORK)]);
    await noteOn(page, 'Read by the sea');
    await back(page);
    expect(said).toEqual([
      ['The highlight’s note may not have been saved', 'Your Marfa didn’t answer.'],
    ]);
    expect(sent('change-highlight')).toHaveLength(1);
    await noteOn(page, 'Read on the train');
    expect(sent('change-highlight').at(-1)).toEqual({
      kind: 'change-highlight',
      id: 'h1',
      change: { field: 'note', note: 'Read on the train' },
    });
  });

  it('keeps the read of the highlights that being shown again starts', async () => {
    const page = await started();
    await vi.advanceTimersByTimeAsync(31_000);
    await back(page);
    const highlights = [highlight('h1', PAPERWORK)];
    await answer('page-highlights', { settings: settings(), saved: true, highlights });
    expect(painted()).toBe(1);
  });

  it('does nothing on a page not from the cache, or for an event the page made', async () => {
    const page = await started([highlight('h1', PAPERWORK)]);
    await noteOn(page, 'Read by the sea');
    await back(page, false);
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    await vi.advanceTimersByTimeAsync(0);
    expect(said).toEqual([]);
  });
});

describe('reading the highlights again', () => {
  it('drops them on a page that moved in place and can’t be read', async () => {
    const { highlighter: page } = await started([highlight('h1', PAPERWORK)]);
    history.pushState(null, '', '/elsewhere');
    page.refresh();
    await answer('page-highlights', { settings: settings(), saved: false, unreadable: true });
    expect(painted()).toBe(0);
  });

  it('keeps them, without the bar, on a page the worker can no longer read, until it can', async () => {
    const { highlighter: page, inside } = await started([highlight('h1', PAPERWORK)]);
    page.refresh();
    await answer('page-highlights', { settings: settings(), saved: false, unreadable: true });
    expect(painted()).toBe(1);
    expect(() => barFor(inside, PAPERWORK)).toThrow('no bar');
    page.refresh();
    const highlights = [highlight('h1', PAPERWORK)];
    await answer('page-highlights', { settings: settings(), saved: true, highlights });
    expect(() => barFor(inside, 'the trains')).not.toThrow();
  });

  it('sends a change to a highlight Marfa lists again, once deleted here or never answered for', async () => {
    const { highlighter: page, inside } = await started([highlight('h1', PAPERWORK)]);
    cardFor(inside, 'h1').delete();
    await vi.advanceTimersByTimeAsync(0);
    await answer('delete-highlight', null);
    barFor(inside, 'the trains').color('blue');
    await vi.advanceTimersByTimeAsync(0);
    await answer('add-highlight', UNREACHABLE);
    page.refresh();
    await answer('page-highlights', {
      settings: settings(),
      saved: true,
      highlights: [highlight('h1', PAPERWORK), highlight('made-1', 'the trains')],
    });
    for (const id of ['h1', 'made-1']) cardFor(inside, id).color('pink');
    await vi.advanceTimersByTimeAsync(0);
    expect(sent('change-highlight')).toHaveLength(2);
  });

  it('waits until the tab is shown', async () => {
    const { highlighter: page } = await started();
    hidden = true;
    page.refresh();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent('page-highlights')).toHaveLength(0);
    hidden = false;
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(sent('page-highlights')).toHaveLength(1);
  });
});

describe('the settings, which the worker gives', () => {
  function offered(inside: Inside): boolean {
    const showBar = vi.spyOn(OnPage.prototype, 'showBar');
    document.getSelection()?.removeAllRanges();
    inside.pressed();
    select(PAPERWORK);
    inside.offerBar();
    const shown = showBar.mock.calls.length > 0;
    showBar.mockRestore();
    return shown;
  }

  it('follows the settings in each answer, and a change the worker tells it of at once', async () => {
    const { highlighter: page, inside } = await started(
      [],
      settings({ showBarOnSelection: false }),
    );
    expect(offered(inside)).toBe(false);
    page.settingsChanged(settings());
    expect(offered(inside)).toBe(true);
  });

  it('keeps a change the worker told it of over an answer read before it', async () => {
    const { highlighter: page, inside } = await started();
    page.refresh();
    await vi.advanceTimersByTimeAsync(0);
    page.settingsChanged(settings({ showBarOnSelection: false }));
    await answer('page-highlights', { settings: settings(), saved: true, highlights: [] });
    expect(offered(inside)).toBe(false);
  });
});

describe('the paint rules', () => {
  it('are added to the page only once something is painted', async () => {
    const { highlighter: page } = await started([highlight('h1', 'words the page never shows')]);
    expect(document.adoptedStyleSheets).toHaveLength(0);
    page.refresh();
    await answer('page-highlights', {
      settings: settings(),
      saved: true,
      highlights: [highlight('h1', PAPERWORK)],
    });
    expect(document.adoptedStyleSheets).toHaveLength(1);
  });
});
