// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { Highlight } from '../lib/highlights';
import { Painter, type RangeSet } from '../lib/painter';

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

const ARTICLE =
  '<p>The hard part is not the trains. It is the paperwork between them.</p>' +
  '<p>Each country runs its own tracks, its own drivers and its own rules.</p>';

function highlight(id: string, exact: string, more: Partial<Highlight> = {}): Highlight {
  return {
    id,
    version: 1,
    text: exact,
    note: '',
    color: 'yellow',
    anchor: { exact, prefix: '', suffix: '' },
    createdAt: `2026-12-20T10:00:0${id}Z`,
    ...more,
  };
}

let registry: Map<string, unknown>;
let painter: Painter;

function painted(name: string): string[] {
  const set = registry.get(`marfa-for-chrome-${name}`) as FakeSet | undefined;
  return set === undefined ? [] : [...set.ranges].map((range) => range.toString());
}

beforeEach(() => {
  document.body.innerHTML = ARTICLE;
  registry = new Map();
  painter = new Painter({
    registry,
    newSet: () => new FakeSet(),
    root: () => document.body,
    fromPoint: () => [],
  });
});

describe('painting a page’s highlights', () => {
  it('paints each found highlight in its color', () => {
    painter.show([
      highlight('1', 'not the trains'),
      highlight('2', 'its own drivers', { color: 'blue' }),
    ]);
    expect(painted('yellow')).toEqual(['not the trains']);
    expect(painted('blue')).toEqual(['its own drivers']);
    expect(painter.lost).toBe(false);
    expect(painter.unpainted).toBe(0);
  });

  it('keeps a highlight it can’t find, unpainted, and says so', () => {
    painter.show([highlight('1', 'Nothing on this page reads like this at all')]);
    expect(painted('yellow')).toEqual([]);
    expect(painter.highlights).toHaveLength(1);
    expect(painter.unpainted).toBe(1);
  });

  it('never paints a highlight with no quote, and never looks for it again', () => {
    painter.show([highlight('1', 'x', { anchor: null })]);
    expect(painter.unpainted).toBe(0);
  });

  it('finds a highlight the page adds later', () => {
    painter.show([highlight('1', 'arrive rested')]);
    expect(painter.repaint()).toBe(0);
    document.body.insertAdjacentHTML('beforeend', '<p>They want to arrive rested.</p>');
    expect(painter.repaint()).toBe(1);
    expect(painted('yellow')).toEqual(['arrive rested']);
  });

  it('waits for words it finds only in text the page never shows', () => {
    document.body.insertAdjacentHTML(
      'beforeend',
      '<script>later.innerHTML = "<p>They want to arrive rested.</p>";</script>',
    );
    painter.show([highlight('1', 'They want to arrive rested.')]);
    expect(painter.unpainted).toBe(1);
    document.body.insertAdjacentHTML('beforeend', '<p>They want to arrive rested.</p>');
    expect(painter.repaint()).toBe(1);
    expect(painted('yellow')).toEqual(['They want to arrive rested.']);
  });

  it('paints again when the page renders its text anew', () => {
    painter.show([highlight('1', 'its own drivers')]);
    document.body.innerHTML = ARTICLE;
    expect(painter.lost).toBe(true);
    painter.repaint();
    expect(painted('yellow')).toEqual(['its own drivers']);
    expect(painter.lost).toBe(false);
  });

  it('puts back its registry entry when the page takes it out', () => {
    painter.show([highlight('1', 'not the trains')]);
    registry.clear();
    painter.add(highlight('2', 'x'), rangeOf('its own rules'));
    expect(painted('yellow')).toEqual(['not the trains', 'its own rules']);
  });

  it('moves a highlight to its new color', () => {
    painter.show([highlight('1', 'not the trains')]);
    painter.update('1', { color: 'green', version: 2 });
    expect(painted('yellow')).toEqual([]);
    expect(painted('green')).toEqual(['not the trains']);
    expect(painter.get('1')?.version).toBe(2);
  });

  it('takes a deleted highlight off the page', () => {
    painter.show([highlight('1', 'not the trains'), highlight('2', 'its own rules')]);
    painter.remove('1');
    expect(painted('yellow')).toEqual(['its own rules']);
    expect(painter.highlights.map((each) => each.id)).toEqual(['2']);
  });

  it('takes all its paint and registry entries off when hidden, and paints again when shown', () => {
    painter.show([highlight('1', 'not the trains')]);
    painter.setVisible(false);
    expect(registry.size).toBe(0);
    expect(painter.highlights).toHaveLength(1);
    painter.setVisible(true);
    expect(painted('yellow')).toEqual(['not the trains']);
  });

  it('leaves the page’s own registry entries alone', () => {
    registry.set('the-pages-own', new FakeSet());
    painter.show([highlight('1', 'not the trains')]);
    painter.clear();
    expect([...registry.keys()]).toEqual(['the-pages-own']);
  });

  it('notes the painted highlights with a note, for their marks', () => {
    painter.show([
      highlight('1', 'not the trains', { note: 'The case for the trip.' }),
      highlight('2', 'its own rules', { note: '  ' }),
      highlight('3', 'Nowhere on this page at all, really', { note: 'Lost.' }),
    ]);
    expect(painter.noted().map(({ highlight: each }) => each.id)).toEqual(['1']);
  });
});

function rangeOf(text: string): Range {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const at = node.nodeValue?.indexOf(text) ?? -1;
    if (at === -1) continue;
    const range = document.createRange();
    range.setStart(node, at);
    range.setEnd(node, at + text.length);
    return range;
  }
  throw new Error(`No ${text}`);
}

describe('finding the highlight clicked', () => {
  it('answers the newest of the highlights Chrome paints at the point', () => {
    let atPoint: Range[] = [];
    const clicked = new Painter({
      registry,
      newSet: () => new FakeSet(),
      root: () => document.body,
      fromPoint: () => [{ ranges: atPoint }],
    });
    clicked.show([
      highlight('1', 'its own tracks, its own drivers'),
      highlight('2', 'its own drivers'),
    ]);
    atPoint = ['1', '2'].map((id) => clicked.rangeOf(id) ?? new Range());
    expect(clicked.at(10, 10)?.id).toBe('2');
    atPoint = [new Range()];
    expect(clicked.at(10, 10)).toBeNull();
  });

  it.each([
    ['can’t say what it paints at a point', undefined],
    ['finds nothing at the point', () => []],
  ])('uses the caret position where Chrome %s', (_, fromPoint) => {
    const clicked = new Painter({
      registry,
      newSet: () => new FakeSet(),
      root: () => document.body,
      fromPoint,
      caretAt: () => {
        const range = rangeOf('drivers');
        return { node: range.startContainer, offset: range.startOffset + 2 };
      },
    });
    clicked.show([highlight('1', 'its own drivers'), highlight('2', 'not the trains')]);
    const rect = { left: 0, right: 100, top: 0, bottom: 20 } as DOMRect;
    for (const id of ['1', '2']) {
      const range = clicked.rangeOf(id);
      if (range !== null) range.getClientRects = () => [rect] as unknown as DOMRectList;
    }
    expect(clicked.at(10, 10)?.id).toBe('1');
    expect(clicked.at(200, 10)).toBeNull();
  });
});
