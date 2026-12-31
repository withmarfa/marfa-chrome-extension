import { MOST_QUOTE, PageText } from './anchor';
import { linesOf, placeCard, placeMark, selectionKind, showsBar, type Box, type Size } from './bar';
import { PAINT_BUDGET, RetryBudget } from './budget';
import { paintRules } from './highlight-colors';
import type { Highlight } from './highlights';
import { Later } from './later';
import { AskError, type Answers, type HighlightChange, type Request } from './messages';
import { OnPage } from './on-page';
import { Painter, type PainterDeps } from './painter';
import { PROBLEM_MS } from './pill';
import type { Color, OnPageSettings } from './settings';

export interface HighlighterDeps {
  doc: Document;
  ask: <R extends Request>(request: R) => Promise<Answers[R['kind']]>;
  newId: () => string;
  painter: Omit<PainterDeps, 'root'>;
  now: () => number;
  /** Whether the extension that injected the script is still there: an update or removal leaves it orphaned. */
  alive: () => boolean;
  /** Says on the page itself that a write failed, and why, when no bar or card is left to say it. */
  sayOnPage: (words: string, why: string) => void;
}

/** A pause in changes to the page before it is read again, and the longest a stream of changes can put it off. */
const SETTLE_MS = 250;
const MOST_SETTLE_MS = 1_000;
/** How long the page's highlights stay fresh while the tab is hidden. */
const FRESH_MS = 30_000;
const NOTE_MS = 600;
/** How long after a move in place a new canonical link has the page read again. */
const READ_AGAIN_MS = 10_000;

/** What the bar or the card says when a write fails, and whether trying again could help. */
export function wordsForFailure(error: unknown): { words: string; retry: boolean } {
  if (error instanceof AskError) {
    if (error.signedOut) {
      return { words: 'Sign in to your Marfa again from the toolbar button.', retry: false };
    }
    switch (error.problem?.kind) {
      case 'unreachable':
        return { words: 'Can’t connect to your Marfa.', retry: true };
      case 'gone':
        return { words: 'This highlight is no longer in your Marfa.', retry: false };
      case 'conflict':
        return { words: 'This highlight kept changing in your Marfa.', retry: true };
      case 'highlights-off':
        return { words: 'Highlights are turned off in Settings.', retry: false };
      case 'not-allowed':
        return {
          words: 'Marfa for Chrome isn’t allowed to save highlights yet. Allow it in Settings.',
          retry: false,
        };
      default:
        return { words: 'Your Marfa didn’t save this.', retry: true };
    }
  }
  // No reply came, as when Chrome stops the worker, so Marfa may have made the write.
  return { words: 'Your Marfa didn’t answer.', retry: true };
}

function isGone(error: unknown): boolean {
  return error instanceof AskError && error.problem?.kind === 'gone';
}

/** What the page says of a write that failed. Marfa can have made it all the same, when only its answer was lost. */
const LOST = {
  add: 'The highlight may not have been saved',
  color: 'The highlight’s color may not have been changed',
  note: 'The highlight’s note may not have been saved',
  delete: 'The highlight may not have been deleted',
  several: 'Changes to your highlights may not have been saved',
} as const;

type Write = Exclude<keyof typeof LOST, 'several'>;

/** Whether Marfa's answer shows a change made elsewhere since the version the page knew. */
export function changedElsewhere(known: number, answered: number): boolean {
  return answered > known + 1;
}

function boxOf(rect: DOMRect): Box {
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
}

function boxesOf(range: Range): Box[] {
  return Array.from(range.getClientRects())
    .filter((rect) => rect.width > 0 || rect.height > 0)
    .map(boxOf);
}

function blockOf(node: Node): Element | null {
  let element = node instanceof Element ? node : node.parentElement;
  while (element !== null) {
    const display = getComputedStyle(element).display;
    if (!display.startsWith('inline') && display !== 'contents') return element;
    element = element.parentElement;
  }
  return null;
}

/** How many text nodes after a highlight are read to find where its last line ends. */
const MOST_AFTER = 100;

/** The boxes of the text after `range` in its block, up to the first on a line below `end`. */
function textAfter(range: Range, end: Box): Box[] {
  const start = range.endContainer;
  const block = blockOf(start);
  if (block === null) return [];
  const walker = block.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  walker.currentNode = start;
  const piece = block.ownerDocument.createRange();
  const boxes: Box[] = [];
  let node = start instanceof Text ? start : walker.nextNode();
  for (let read = 0; node instanceof Text && read < MOST_AFTER; read++) {
    if (range.comparePoint(node, node.length) === 1) {
      piece.setStart(node, node === start ? range.endOffset : 0);
      piece.setEnd(node, node.length);
      for (const rect of Array.from(piece.getClientRects())) {
        if (rect.top >= end.top + end.height / 2) return boxes;
        boxes.push(boxOf(rect));
      }
    }
    node = walker.nextNode();
  }
  return boxes;
}

const INTERACTIVE =
  'a[href], button, input, textarea, select, label, summary, [contenteditable], [role="button"]';

/**
 * Marfa's list from a load, with each highlight added here that the load can't list yet: `added` holds the first
 * load that lists each one.
 */
export function withAdded(
  listed: Highlight[],
  added: ReadonlyMap<string, number>,
  load: number,
  painted: (id: string) => Highlight | undefined,
): Highlight[] {
  const missing = [...added]
    .filter(([id, listedFrom]) => listedFrom > load && !listed.some((each) => each.id === id))
    .flatMap(([id]) => painted(id) ?? []);
  return [...listed, ...missing];
}

/**
 * Paints the saved page's highlights, offers the bar on a selection and the card on a click. It writes only through
 * the worker, and only from the owner's own presses, read from trusted events.
 */
export class Highlighter {
  private readonly ui: OnPage;
  private readonly painter: Painter;
  private readonly budget: RetryBudget;
  private readonly sheet: CSSStyleSheet;
  private settings: OnPageSettings | null = null;
  /** Counts the worker's messages that settings changed, so an answer read before one can't undo it. */
  private settingsChanges = 0;
  private saved = false;
  private address = '';
  private generation = 0;
  private loadedAt = 0;
  private observer: MutationObserver | null = null;
  private settle: { timer: number; since: number } | null = null;
  private frame: number | null = null;
  private selectionAt: Range | null = null;
  /** The selection as the owner's last press began, until the bar reads it: the bar offers only one the press made. */
  private pressedFrom: Ends | undefined;
  /** Until then after a move in place, a canonical link unlike the one last read has the page read again. */
  private readAgainUntil = 0;
  private readAs: string | null = null;
  private readonly writes = new Map<string, Promise<void>>();
  /** What ends each request still unanswered. */
  private readonly unanswered = new Set<(error: Error) => void>();
  /** The ones unanswered as the page was last left. */
  private leftWith: ((error: Error) => void)[] = [];
  /** Highlights added here, with the first load that lists them: one sent before Marfa answered may not. */
  private readonly added = new Map<string, number>();
  /**
   * Highlights deleted here or never saved, so a write still waiting for one has nothing left to change. Marfa lists
   * one again after a restore, or a save whose answer was lost.
   */
  private readonly gone = new Set<string>();
  private notes: { id: string; later: Later<string> } | null = null;
  /** The failed write the page last spoke of, empty for several, and until when it shows. */
  private said = { about: '', until: 0 };
  private readonly undo: (() => void)[] = [];

  constructor(private readonly deps: HighlighterDeps) {
    this.ui = new OnPage(deps.doc);
    this.painter = new Painter({ ...deps.painter, root: () => deps.doc.body });
    this.budget = new RetryBudget({ ...PAINT_BUDGET, now: deps.now });
    this.sheet = new CSSStyleSheet();
    this.sheet.replaceSync(paintRules());
  }

  async start(): Promise<void> {
    this.listen();
    await this.whenShown(() => this.load());
  }

  /** Reads the page's highlights again, as after a save, a move to the Bin or a restore. */
  refresh(): void {
    void this.whenShown(() => this.load());
  }

  /**
   * The tab's address changed: a page that navigates in place gets its own highlights. Its canonical link, which
   * finds the saved page with the address, may change only as it renders the new page, so it is read again then.
   */
  navigated(): void {
    if (this.pageAddress() === this.address) return;
    this.readAgainUntil = this.deps.now() + READ_AGAIN_MS;
    this.reset();
    void this.whenShown(() => this.load());
  }

  /** Settings changed in any window, as the worker tells every tab. */
  settingsChanged(settings: OnPageSettings): void {
    this.settingsChanges++;
    this.useSettings(settings);
    if (!showsBar(this.barConditions()) && this.ui.barChoosing) this.ui.hideBar();
    if (!settings.highlights.showOnPages) this.ui.closeCard();
    this.afterPaint();
  }

  /** Takes everything the highlighter put on the page off it, and stops listening. */
  stop(): void {
    this.readAgainUntil = 0;
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    if (this.settle !== null) clearTimeout(this.settle.timer);
    this.reset();
    this.observer?.disconnect();
    for (const undo of this.undo.splice(0)) undo();
    this.ui.remove();
    this.unstyle();
  }

  private useSettings(settings: OnPageSettings): void {
    this.settings = settings;
    this.painter.setVisible(settings.highlights.showOnPages);
  }

  private canonical(): string | null {
    return this.deps.doc.querySelector('link[rel~="canonical" i]')?.getAttribute('href') ?? null;
  }

  private readingAgain(): boolean {
    return this.deps.now() < this.readAgainUntil;
  }

  private pageAddress(): string {
    return this.deps.doc.location.href.split('#')[0] ?? '';
  }

  private async whenShown(run: () => Promise<void>): Promise<void> {
    const doc = this.deps.doc as Document & { prerendering?: boolean };
    if (doc.prerendering === true) {
      doc.addEventListener('prerenderingchange', () => void this.whenShown(run), { once: true });
      return;
    }
    if (doc.visibilityState === 'visible') await run();
    else this.loadedAt = 0;
  }

  private ask<R extends Request>(request: R): Promise<Answers[R['kind']]> {
    const { promise: ended, reject: end } = Promise.withResolvers<never>();
    this.unanswered.add(end);
    return Promise.race([this.deps.ask(request), ended]).finally(() => this.unanswered.delete(end));
  }

  private pageHidden(): void {
    this.leftWith = [...this.unanswered];
  }

  /**
   * Chrome never settles a message still unanswered when its page goes into the back/forward cache. A write isn't
   * sent again: the owner may have changed the highlight in another document since. Chrome fires `visibilitychange`
   * first, so a read it started is under way by now.
   */
  private pageShown({ persisted }: Pick<PageTransitionEvent, 'persisted'>): void {
    if (!persisted) return;
    for (const end of this.leftWith) end(new Error('No answer'));
  }

  private async load(): Promise<void> {
    if (!this.deps.alive()) {
      this.stop();
      return;
    }
    const generation = ++this.generation;
    const address = this.pageAddress();
    this.readAs = this.canonical();
    const changes = this.settingsChanges;
    let answer: Answers['page-highlights'];
    try {
      answer = await this.ask({ kind: 'page-highlights' });
    } catch {
      return;
    }
    if (generation !== this.generation) return;
    // Chrome tells the worker of a move in place only in a tab it can read.
    const moved = address !== this.address;
    this.address = address;
    this.loadedAt = this.deps.now();
    this.saved = answer.saved;
    if (answer.saved) for (const { id } of answer.highlights) this.gone.delete(id);
    if (changes === this.settingsChanges) this.useSettings(answer.settings);
    if (!answer.saved && this.ui.barChoosing) this.ui.hideBar();
    // Without the bar, which couldn't save: only a change to a highlight already shown works without the page.
    if (!answer.saved && answer.unreadable === true && !moved) {
      this.afterPaint();
      return;
    }
    this.budget.reset();
    this.painter.show(
      answer.saved
        ? withAdded(answer.highlights, this.added, generation, (id) => this.painter.get(id))
        : [],
    );
    for (const [id, listedFrom] of this.added) if (listedFrom <= generation) this.added.delete(id);
    const open = this.ui.cardOpen;
    const fresh = open === null ? undefined : this.painter.get(open);
    if (fresh === undefined) {
      this.notes = null;
      this.ui.closeCard();
    } else {
      this.ui.setColor(fresh.color);
      if (this.notes?.later.pending !== true) this.ui.setNote(fresh.note);
    }
    this.afterPaint();
  }

  private reset(): void {
    this.generation++;
    // Before the highlights go: closing the card sends a note still waiting, which needs its highlight.
    this.closeCard();
    this.saved = false;
    this.address = '';
    this.added.clear();
    this.painter.clear();
    this.hideBar();
    this.afterPaint();
  }

  /** Keeps the style sheet, the observer and the marks as what is painted needs. */
  private afterPaint(): void {
    const showing = this.settings?.highlights.showOnPages === true;
    if (showing && this.painter.paintedCount > 0) this.style();
    else this.unstyle();
    const watching = (showing && this.painter.highlights.length > 0) || this.readingAgain();
    if (watching && this.observer === null) {
      this.observer = new MutationObserver((records) => {
        this.changed(records);
      });
      this.observer.observe(this.deps.doc.documentElement, {
        childList: true,
        subtree: true,
        characterData: true,
        attributeFilter: ['href'],
      });
    } else if (!watching && this.observer !== null) {
      this.observer.disconnect();
      this.observer = null;
    }
    this.schedule();
  }

  private style(): void {
    const doc = this.deps.doc;
    if (!doc.adoptedStyleSheets.includes(this.sheet)) {
      doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, this.sheet];
    }
  }

  private unstyle(): void {
    const doc = this.deps.doc;
    if (doc.adoptedStyleSheets.includes(this.sheet)) {
      doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((sheet) => sheet !== this.sheet);
    }
  }

  private changed(records: MutationRecord[]): void {
    if (!this.deps.alive()) {
      this.stop();
      return;
    }
    const host = this.deps.doc.documentElement;
    const own = (node: Node) => node.parentNode === host && node.nodeName === 'MARFA-FOR-CHROME';
    const theirs = records.some((record) =>
      record.type === 'attributes'
        ? this.readingAgain()
        : record.type === 'characterData' ||
          ![...record.addedNodes, ...record.removedNodes].every(own),
    );
    if (!theirs) return;
    const now = this.deps.now();
    if (this.settle !== null) {
      clearTimeout(this.settle.timer);
      if (now - this.settle.since >= MOST_SETTLE_MS) {
        this.settled();
        return;
      }
    }
    const since = this.settle?.since ?? now;
    this.settle = {
      since,
      timer: window.setTimeout(() => {
        this.settled();
      }, SETTLE_MS),
    };
  }

  private settled(): void {
    this.settle = null;
    if (this.readingAgain() && this.canonical() !== this.readAs)
      void this.whenShown(() => this.load());
    const lost = this.painter.lost;
    // A highlight the page changed under is always looked for; one never found, only while the budget lasts.
    if (lost || (this.painter.unpainted > 0 && this.budget.searching)) {
      if (!this.budget.take()) {
        const timer = window.setTimeout(() => {
          this.settled();
        }, PAINT_BUDGET.everyMs);
        this.settle = { since: this.deps.now(), timer };
        return;
      }
      if (this.painter.repaint() === 0) this.budget.foundNothing();
    }
    this.afterPaint();
  }

  /** Places the bar, the card and the marks on the next frame, reading the layout once. */
  private schedule(): void {
    if (this.frame !== null) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      this.place();
    });
  }

  private place(): void {
    const view = { width: innerWidth, height: innerHeight };
    const marks = this.painter.noted().flatMap(({ highlight, range }) => {
      const rects = range.getClientRects();
      const last = rects[rects.length - 1];
      if (last === undefined || last.bottom < 0 || last.top > view.height) return [];
      const end = boxOf(last);
      return [
        {
          id: highlight.id,
          color: highlight.color,
          ...placeMark(end, textAfter(range, end), view),
        },
      ];
    });
    this.ui.setMarks(marks, (id, mark) => {
      this.openCard(id, mark, mark.left + mark.width / 2, false);
    });
    if (this.selectionAt !== null && this.ui.barShown) {
      const lines = linesOf(boxesOf(this.selectionAt));
      if (lines !== null) this.ui.moveBar(lines.first, lines.last);
    }
    this.ui.reposition();
  }

  private barConditions(selection: ReturnType<typeof selectionKind> = 'text') {
    return {
      saved: this.saved,
      showBarOnSelection: this.settings?.highlights.showBarOnSelection === true,
      highlightKind: this.settings?.highlightKind === true,
      selection,
    };
  }

  private listen(): void {
    const doc = this.deps.doc;
    const on = <K extends keyof WindowEventMap>(
      type: K,
      handle: (event: WindowEventMap[K]) => void,
      options: AddEventListenerOptions = { capture: true, passive: true },
    ) => {
      const listener = (event: WindowEventMap[K]) => {
        if (!event.isTrusted) return;
        if (!this.deps.alive()) {
          this.stop();
          return;
        }
        handle(event);
      };
      window.addEventListener(type, listener, options);
      this.undo.push(() => {
        window.removeEventListener(type, listener, options);
      });
    };
    on('mouseup', (event) => {
      if (event.button !== 0 || this.ui.holds(event)) return;
      setTimeout(() => {
        this.offerBar();
      }, 0);
    });
    on('keyup', (event) => {
      if (this.ui.holds(event)) return;
      if (event.key === 'Escape') return;
      if (event.shiftKey || event.key === 'a' || event.key === 'Shift') this.offerBar();
    });
    on('keydown', (event) => {
      if (!event.repeat && !this.ui.holds(event)) this.pressed();
      if (event.key !== 'Escape') return;
      if (this.ui.cardOpen !== null) this.closeCard();
      else if (this.ui.barShown) this.hideBar();
    });
    on('pointerdown', (event) => {
      if (this.ui.holds(event)) return;
      if (event.button === 0) this.pressed();
      if (this.ui.cardOpen !== null) this.closeCard();
      if (this.ui.barChoosing) this.hideBar();
    });
    on('click', (event) => {
      this.clicked(event);
    });
    on('scroll', () => {
      this.schedule();
    });
    on('resize', () => {
      this.schedule();
    });
    on('pagehide', () => {
      this.pageHidden();
    });
    on('pageshow', (event) => {
      this.pageShown(event);
    });
    const selectionChanged = () => {
      if (this.ui.barChoosing && doc.getSelection()?.isCollapsed !== false) this.hideBar();
    };
    doc.addEventListener('selectionchange', selectionChanged, { passive: true });
    const visibility = () => {
      if (doc.visibilityState === 'visible' && this.deps.now() - this.loadedAt > FRESH_MS) {
        void this.load();
      }
    };
    doc.addEventListener('visibilitychange', visibility, { passive: true });
    this.undo.push(() => {
      doc.removeEventListener('selectionchange', selectionChanged);
      doc.removeEventListener('visibilitychange', visibility);
    });
  }

  private hideBar(): void {
    this.selectionAt = null;
    this.ui.hideBar();
  }

  private pressed(): void {
    this.pressedFrom = endsOf(this.deps.doc.getSelection());
  }

  private offerBar(): void {
    const doc = this.deps.doc;
    const from = this.pressedFrom;
    this.pressedFrom = undefined;
    if (!showsBar(this.barConditions(selectionKind(doc)))) return;
    const selection = doc.getSelection();
    if (selection === null || selection.rangeCount === 0) return;
    // A selection the page's script made, rather than the owner's press, gets no bar.
    if (from === undefined || sameEnds(from, endsOf(selection))) return;
    const range = selection.getRangeAt(0);
    const lines = linesOf(boxesOf(range));
    if (lines === null) return;
    const { first, last } = lines;
    this.selectionAt = range.cloneRange();
    let pressed = false;
    // One highlight from a bar: a double-click, or a second color pressed quickly, would make another.
    const make = (color: Color, withNote: boolean) => {
      if (pressed) return;
      pressed = true;
      void this.highlight(color, withNote);
    };
    this.ui.showBar(first, last, {
      color: (color) => {
        make(color, false);
      },
      note: () => {
        make(this.settings?.highlights.defaultColor ?? 'yellow', true);
      },
    });
  }

  /** Makes a highlight of the selection: painted now, saved by the worker, which reads the selection's Markdown. */
  private async highlight(color: Color, withNote: boolean): Promise<void> {
    const doc = this.deps.doc;
    const selection = doc.getSelection();
    const range = selection !== null && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
    if (range === null || range.collapsed) {
      this.hideBar();
      return;
    }
    const text = PageText.of(doc.body);
    const quote = text.describe(range);
    if (quote === null) {
      this.hideBar();
      return;
    }
    if (quote.exact.length > MOST_QUOTE) {
      this.ui.showBarProblem('This selection is too long to highlight.');
      return;
    }
    // Where the card for Add Note opens when the highlight isn't painted: Show highlights on pages is off.
    const selected = Array.from(range.getClientRects());
    const id = this.deps.newId();
    const made: Highlight = {
      id,
      version: 0,
      text: quote.exact,
      note: '',
      color,
      anchor: {
        exact: quote.exact,
        prefix: quote.prefix,
        suffix: quote.suffix,
        start: quote.start,
      },
      createdAt: new Date(this.deps.now()).toISOString(),
    };
    this.painter.add(made, text.range(quote.start, quote.end));
    this.added.set(id, Infinity);
    this.afterPaint();
    // In its turn, so a card opened on the highlight meanwhile writes only once Marfa has it.
    await this.inTurn(id, async () => {
      let answered: Highlight;
      try {
        answered = await this.ask({
          kind: 'add-highlight',
          highlight: { id, quote, text: quote.exact, color },
        });
      } catch (error) {
        this.added.delete(id);
        this.gone.add(id);
        this.painter.remove(id);
        if (this.ui.cardOpen === id) this.closeCard();
        this.afterPaint();
        if (this.ui.barShown) this.ui.showBarProblem(wordsForFailure(error).words);
        else this.sayLost(id, 'add', error);
        return;
      }
      this.added.set(id, this.generation + 1);
      this.painter.update(id, answered);
      this.afterPaint();
      doc.getSelection()?.removeAllRanges();
      this.selectionAt = null;
      if (withNote) {
        this.ui.hideBar();
        const painted = this.painter.rangeOf(id);
        const rects = painted === null ? selected : Array.from(painted.getClientRects());
        const last = rects[rects.length - 1];
        if (last !== undefined) this.openCard(id, last, last.right, true);
      } else {
        this.ui.showSaved();
      }
    });
  }

  private clicked(event: MouseEvent): void {
    if (event.button !== 0 || this.ui.holds(event)) return;
    if (this.painter.highlights.length === 0) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest(INTERACTIVE) != null) return;
    const { clientX, clientY } = event;
    // Chrome collapses a selection clicked inside only after the click event, as after ⌃⇧H.
    setTimeout(() => {
      this.clickedAt(clientX, clientY);
    }, 0);
  }

  private clickedAt(clientX: number, clientY: number): void {
    if (this.deps.doc.getSelection()?.isCollapsed === false) return;
    const found = this.painter.at(clientX, clientY);
    if (found === null) return;
    const range = this.painter.rangeOf(found.id);
    const rects = range === null ? [] : Array.from(range.getClientRects());
    const line = rects.find((rect) => clientY >= rect.top && clientY <= rect.bottom) ?? rects[0];
    if (line === undefined) return;
    this.openCard(found.id, line, clientX, false);
  }

  private openCard(id: string, line: DOMRect, x: number, focusNote: boolean): void {
    const highlight = this.painter.get(id);
    if (highlight === undefined) return;
    this.closeCard();
    this.hideBar();
    const startedAt = this.painter.rangeOf(id)?.getBoundingClientRect() ?? line;
    const opened = { left: line.left, top: line.top, width: line.width, height: line.height };
    // The card keeps its place against the highlight as the page scrolls under it.
    const place = (size: Size) => {
      const now = this.painter.rangeOf(id)?.getBoundingClientRect() ?? startedAt;
      const moved = {
        ...opened,
        left: opened.left + now.left - startedAt.left,
        top: opened.top + now.top - startedAt.top,
      };
      return placeCardAt(moved, x + now.left - startedAt.left, size);
    };
    this.notes = {
      id,
      later: new Later<string>(
        (note) => this.change(id, { field: 'note', note }),
        NOTE_MS,
        () => undefined,
      ),
    };
    this.ui.openCard(
      id,
      { color: highlight.color, note: highlight.note },
      place,
      {
        color: (color) => void this.change(id, { field: 'color', color }),
        note: (note) => {
          this.notes?.later.set(note);
        },
        delete: () => void this.remove(id),
      },
      focusNote,
    );
  }

  private closeCard(): void {
    void this.notes?.later.flush();
    this.notes = null;
    this.ui.closeCard();
  }

  /** One write at a time for each highlight, in the order they were made. */
  private inTurn(id: string, write: () => Promise<void>): Promise<void> {
    const turn = (this.writes.get(id) ?? Promise.resolve()).then(() =>
      this.gone.has(id) ? undefined : write(),
    );
    this.writes.set(
      id,
      turn.catch(() => undefined),
    );
    return turn;
  }

  private change(id: string, change: HighlightChange): Promise<void> {
    const before = this.painter.get(id);
    if (change.field === 'color') {
      if (before === undefined) return Promise.resolve();
      this.painter.update(id, { color: change.color });
      this.ui.setColor(change.color);
      this.afterPaint();
    }
    return this.inTurn(id, async () => {
      const known = this.painter.get(id)?.version ?? before?.version;
      try {
        const edited = await this.ask({ kind: 'change-highlight', id, change });
        this.painter.update(id, {
          version: edited.version,
          ...(change.field === 'color' ? { color: change.color } : { note: change.note }),
        });
        if (this.ui.cardOpen === id) this.ui.say(null);
        if (known !== undefined && changedElsewhere(known, edited.version)) await this.catchUp(id);
      } catch (error) {
        this.failed(id, change.field, error, () => void this.change(id, change));
        if (change.field === 'color' && before !== undefined) {
          this.painter.update(id, { color: before.color });
          if (this.ui.cardOpen === id) this.ui.setColor(before.color);
        }
      }
      this.afterPaint();
    });
  }

  /** Takes what changed elsewhere into the page and the card. */
  private async catchUp(id: string): Promise<void> {
    // The page may have moved in place since, and in Incognito the next one is never looked up unasked.
    if (this.painter.get(id) === undefined) return;
    const answer = await this.ask({ kind: 'page-highlights' }).catch(() => null);
    const fresh =
      answer?.saved === true ? answer.highlights.find((each) => each.id === id) : undefined;
    if (fresh === undefined) return;
    this.painter.update(id, { version: fresh.version, color: fresh.color, note: fresh.note });
    if (this.ui.cardOpen === id) {
      this.ui.setColor(fresh.color);
      if (this.notes?.later.pending !== true) this.ui.setNote(fresh.note);
      this.ui.say({ words: 'Updated with a change made elsewhere.' });
    }
  }

  private remove(id: string): Promise<void> {
    return this.inTurn(id, async () => {
      try {
        await this.ask({ kind: 'delete-highlight', id });
      } catch (error) {
        if (!isGone(error)) {
          this.failed(id, 'delete', error, () => void this.remove(id));
          return;
        }
      }
      this.gone.add(id);
      if (this.notes?.id === id) {
        this.notes.later.cancel();
        this.notes = null;
      }
      this.painter.remove(id);
      if (this.ui.cardOpen === id) this.ui.closeCard();
      this.afterPaint();
    });
  }

  /** The card says why while it is open, with Try Again; once it has closed, the page says what was lost. */
  private failed(id: string, write: Write, error: unknown, retry: () => void): void {
    const { words, retry: again } = wordsForFailure(error);
    if (isGone(error)) {
      this.painter.remove(id);
      this.afterPaint();
    }
    if (this.ui.cardOpen === id) this.ui.say(again ? { words, retry } : { words });
    else this.sayLost(id, write, error);
  }

  /** The page shows one message at a time, so one that replaces another still showing speaks for both. */
  private sayLost(id: string, write: Write, error: unknown): void {
    const now = this.deps.now();
    const about = `${write} ${id}`;
    const several = now < this.said.until && this.said.about !== about;
    this.said = { about: several ? '' : about, until: now + PROBLEM_MS };
    this.deps.sayOnPage(LOST[several ? 'several' : write], wordsForFailure(error).words);
  }
}

/** Where a selection starts and ends, to tell whether a press changed it. */
type Ends = readonly [Node | null, number, Node | null, number];

function endsOf(selection: Selection | null): Ends {
  return selection === null
    ? [null, 0, null, 0]
    : [selection.anchorNode, selection.anchorOffset, selection.focusNode, selection.focusOffset];
}

function sameEnds(one: Ends, other: Ends): boolean {
  return one.every((end, index) => end === other[index]);
}

function placeCardAt(line: Box, x: number, size: Size): { left: number; top: number } {
  const view = { width: document.documentElement.clientWidth || innerWidth, height: innerHeight };
  return placeCard(line, x, size, view);
}
