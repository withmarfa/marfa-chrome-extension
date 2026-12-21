import { PageText } from './anchor';
import { paintName } from './highlight-colors';
import type { Highlight } from './highlights';
import { COLORS, type Color } from './settings';

/** A CSS `Highlight`, as far as painting uses it. */
export interface RangeSet {
  add(range: Range): unknown;
  delete(range: Range): unknown;
  readonly size: number;
}

/** `CSS.highlights`, which the page shares. */
export interface Registry {
  get(name: string): unknown;
  set(name: string, highlight: RangeSet): unknown;
  delete(name: string): unknown;
}

export interface PainterDeps {
  registry: Registry;
  newSet: () => RangeSet;
  /** The element whose text highlights are anchored in: the body, as Marfa counts it. */
  root: () => Element | null;
  /** The highlights Chrome paints at a point (`highlightsFromPoint`), where Chrome has it. */
  fromPoint?: (x: number, y: number) => { ranges: readonly unknown[] }[];
  /**
   * The caret position at a point, used where `fromPoint` finds none of ours: Chrome 161's
   * `highlightsFromPoint` finds nothing while a device scale factor is emulated, as in DevTools.
   */
  caretAt?: (x: number, y: number) => { node: Node; offset: number } | null;
}

interface Painted {
  highlight: Highlight;
  range: Range | null;
  /** The range's text when painted, which tells when the page changed under it. */
  text: string;
}

/**
 * Paints the page's highlights with the CSS Custom Highlight API, one `Highlight` a color, so the page's own DOM is
 * never touched. A highlight that can't be found is kept, unpainted, to look for again.
 */
export class Painter {
  private readonly painted = new Map<string, Painted>();
  private readonly byRange = new Map<Range, string>();
  private readonly sets = new Map<Color, RangeSet>();
  private visible = true;

  constructor(private readonly deps: PainterDeps) {}

  get highlights(): Highlight[] {
    return [...this.painted.values()].map((each) => each.highlight);
  }

  get(id: string): Highlight | undefined {
    return this.painted.get(id)?.highlight;
  }

  rangeOf(id: string): Range | null {
    return this.painted.get(id)?.range ?? null;
  }

  /** The painted highlights with a note, for their marks. */
  noted(): { highlight: Highlight; range: Range }[] {
    return [...this.painted.values()].flatMap(({ highlight, range }) =>
      range !== null && highlight.note.trim() !== '' ? [{ highlight, range }] : [],
    );
  }

  /** Whether the page changed under a painted highlight, as a page that renders its text anew does. */
  get lost(): boolean {
    for (const each of this.painted.values()) {
      if (each.range !== null && !this.holds(each)) return true;
    }
    return false;
  }

  /** How many highlights are painted. */
  get paintedCount(): number {
    let count = 0;
    for (const each of this.painted.values()) if (each.range !== null) count++;
    return count;
  }

  /** How many highlights with a quote aren't painted. */
  get unpainted(): number {
    let count = 0;
    for (const each of this.painted.values()) {
      if (each.highlight.anchor !== null && each.range === null) count++;
    }
    return count;
  }

  /** Replaces the highlights with `highlights`, anchored in one pass over the page's text. */
  show(highlights: Highlight[]): void {
    this.clearPaint();
    this.painted.clear();
    for (const highlight of highlights) {
      this.painted.set(highlight.id, { highlight, range: null, text: '' });
    }
    this.anchorAll(() => true);
  }

  /** Shows the highlights, or leaves them all unpainted, as Show highlights on pages says. */
  setVisible(visible: boolean): void {
    if (this.visible === visible) return;
    this.visible = visible;
    if (visible) this.anchorAll(() => true);
    else this.clearPaint();
  }

  /** A highlight made on the page now, at the range selected. */
  add(highlight: Highlight, range: Range | null): void {
    this.remove(highlight.id);
    const entry = { highlight, range: null, text: '' };
    this.painted.set(highlight.id, entry);
    if (range !== null && this.visible) this.paint(entry, range);
  }

  update(id: string, change: Partial<Omit<Highlight, 'id'>>): void {
    const entry = this.painted.get(id);
    if (entry === undefined) return;
    const { range } = entry;
    if (range !== null) this.unpaint(entry);
    entry.highlight = { ...entry.highlight, ...change };
    if (range !== null) this.paint(entry, range);
  }

  remove(id: string): void {
    const entry = this.painted.get(id);
    if (entry === undefined) return;
    this.unpaint(entry);
    this.painted.delete(id);
  }

  /** Forgets every highlight and takes its paint off the page. */
  clear(): void {
    this.clearPaint();
    this.painted.clear();
  }

  /** Anchors again the highlights the page lost or changed under, in one pass. Answers how many it painted. */
  repaint(): number {
    const lost = [...this.painted.values()].filter(
      (each) => each.highlight.anchor !== null && (each.range === null || !this.holds(each)),
    );
    for (const each of lost) this.unpaint(each);
    const ids = new Set(lost.map((each) => each.highlight.id));
    return this.anchorAll((each) => ids.has(each.highlight.id));
  }

  /** The newest highlight painted at the point, or `null`. */
  at(x: number, y: number): Highlight | null {
    const found = this.fromPoint(x, y);
    if (found.length === 0) found.push(...this.fromCaret(x, y));
    found.sort((one, other) => other.highlight.createdAt.localeCompare(one.highlight.createdAt));
    return found[0]?.highlight ?? null;
  }

  private fromPoint(x: number, y: number): Painted[] {
    const found: Painted[] = [];
    for (const { ranges } of this.deps.fromPoint?.(x, y) ?? []) {
      for (const range of ranges) {
        const id = this.byRange.get(range as Range);
        const entry = id === undefined ? undefined : this.painted.get(id);
        if (entry !== undefined) found.push(entry);
      }
    }
    return found;
  }

  private fromCaret(x: number, y: number): Painted[] {
    const caret = this.deps.caretAt?.(x, y) ?? null;
    if (caret === null) return [];
    return [...this.painted.values()].filter(({ range }) => {
      if (range === null || !range.isPointInRange(caret.node, caret.offset)) return false;
      return Array.from(range.getClientRects()).some(
        (r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom,
      );
    });
  }

  /** Puts back any registry entry the page took out. */
  private register(color: Color): RangeSet {
    let set = this.sets.get(color);
    if (set === undefined) {
      set = this.deps.newSet();
      this.sets.set(color, set);
    }
    if (this.deps.registry.get(paintName(color)) !== set)
      this.deps.registry.set(paintName(color), set);
    return set;
  }

  private holds(entry: Painted): boolean {
    const { range } = entry;
    return (
      range !== null &&
      range.startContainer.isConnected &&
      range.endContainer.isConnected &&
      range.toString() === entry.text
    );
  }

  private anchorAll(which: (entry: Painted) => boolean): number {
    const root = this.deps.root();
    const waiting = [...this.painted.values()].filter(
      (each) => each.range === null && each.highlight.anchor !== null && which(each),
    );
    if (!this.visible || root === null || waiting.length === 0) return 0;
    const text = PageText.of(root);
    let painted = 0;
    for (const entry of waiting) {
      const range = entry.highlight.anchor === null ? null : text.anchor(entry.highlight.anchor);
      if (range === null || range.collapsed) continue;
      this.paint(entry, range);
      painted++;
    }
    return painted;
  }

  private paint(entry: Painted, range: Range): void {
    entry.range = range;
    entry.text = range.toString();
    this.byRange.set(range, entry.highlight.id);
    this.register(entry.highlight.color).add(range);
  }

  private unpaint(entry: Painted): void {
    if (entry.range === null) return;
    this.sets.get(entry.highlight.color)?.delete(entry.range);
    this.byRange.delete(entry.range);
    entry.range = null;
    entry.text = '';
  }

  private clearPaint(): void {
    for (const entry of this.painted.values()) this.unpaint(entry);
    for (const color of COLORS) {
      if (
        this.sets.has(color) &&
        this.deps.registry.get(paintName(color)) === this.sets.get(color)
      ) {
        this.deps.registry.delete(paintName(color));
      }
    }
    this.sets.clear();
  }
}
