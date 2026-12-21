// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  linesOf,
  placeBar,
  placeCard,
  placeMark,
  selectionKind,
  showsBar,
  type BarConditions,
} from '../lib/bar';

const SHOWN: BarConditions = {
  saved: true,
  showBarOnSelection: true,
  highlightKind: true,
  selection: 'text',
};

describe('when the bar shows', () => {
  it('shows for text selected on a saved page', () => {
    expect(showsBar(SHOWN)).toBe(true);
  });

  it('never shows on a page that isn’t saved', () => {
    expect(showsBar({ ...SHOWN, saved: false })).toBe(false);
  });

  it('never shows while Show the bar when you select text is off', () => {
    expect(showsBar({ ...SHOWN, showBarOnSelection: false })).toBe(false);
  });

  it('never shows while the Highlight kind is off', () => {
    expect(showsBar({ ...SHOWN, highlightKind: false })).toBe(false);
  });

  it('never shows for nothing selected, or for a selection in a field or editable text', () => {
    expect(showsBar({ ...SHOWN, selection: 'none' })).toBe(false);
    expect(showsBar({ ...SHOWN, selection: 'editable' })).toBe(false);
  });
});

function page(html: string): Document {
  document.body.innerHTML = html;
  return document;
}

function textIn(doc: Document, selector: string): Node {
  const text = doc.querySelector(selector)?.firstChild;
  if (!text) throw new Error(`No text in ${selector}`);
  return text;
}

function select(doc: Document, node: Node, start: number, end: number): void {
  const range = doc.createRange();
  range.setStart(node, start);
  range.setEnd(node, end);
  const selection = doc.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

describe('what kind of selection it is', () => {
  it('reads text selected in the page', () => {
    const doc = page('<p>Each country runs its own tracks.</p>');
    select(doc, textIn(doc, 'p'), 0, 12);
    expect(selectionKind(doc)).toBe('text');
  });

  it('reads nothing when the selection is collapsed or only whitespace', () => {
    const doc = page('<p>Each   country</p>');
    select(doc, textIn(doc, 'p'), 3, 3);
    expect(selectionKind(doc)).toBe('none');
    select(doc, textIn(doc, 'p'), 4, 7);
    expect(selectionKind(doc)).toBe('none');
  });

  it('reads a selection in a field as editable', () => {
    const doc = page('<input value="Each country"><p>Text</p>');
    const input = doc.querySelector('input');
    if (input === null) throw new Error('No input');
    input.focus();
    input.setSelectionRange(0, 4);
    expect(selectionKind(doc)).toBe('editable');
  });

  it('reads a selection in editable text as editable', () => {
    const doc = page('<div contenteditable="true"><p>Each country</p></div>');
    select(doc, textIn(doc, 'p'), 0, 4);
    expect(selectionKind(doc)).toBe('editable');
  });

  it('reads a page in design mode as editable', () => {
    const doc = page('<p>Each country</p>');
    select(doc, textIn(doc, 'p'), 0, 4);
    doc.designMode = 'on';
    try {
      expect(selectionKind(doc)).toBe('editable');
    } finally {
      doc.designMode = 'off';
    }
  });
});

const VIEW = { width: 1280, height: 715 };

describe('where the bar goes', () => {
  const bar = { width: 230, height: 36 };

  it('sits above the first line, centered on it', () => {
    const first = { left: 800, top: 300, width: 200, height: 31 };
    expect(placeBar(first, first, bar, VIEW)).toEqual({ left: 785, top: 256 });
  });

  it('goes below the last line when there is no room above', () => {
    const first = { left: 800, top: 20, width: 200, height: 31 };
    const last = { left: 300, top: 51, width: 400, height: 31 };
    expect(placeBar(first, last, bar, VIEW)).toEqual({ left: 385, top: 90 });
  });

  it('stays inside the window', () => {
    const first = { left: 1200, top: 300, width: 200, height: 31 };
    expect(placeBar(first, first, bar, VIEW).left).toBe(1280 - 8 - 230);
    const left = { left: -50, top: 300, width: 60, height: 31 };
    expect(placeBar(left, left, bar, VIEW).left).toBe(8);
  });
});

describe('the lines a selection covers', () => {
  it('joins the boxes of one line, as bold words and links split it', () => {
    const rects = [
      { left: 490, top: 400, width: 18, height: 21 },
      { left: 508, top: 400, width: 110, height: 21 },
      { left: 618, top: 402, width: 60, height: 17 },
      { left: 490, top: 426, width: 300, height: 21 },
      { left: 490, top: 452, width: 140, height: 21 },
      { left: 630, top: 450, width: 12, height: 12 },
    ];
    expect(linesOf(rects)).toEqual({
      first: { left: 490, top: 400, width: 188, height: 21 },
      last: { left: 490, top: 450, width: 152, height: 23 },
    });
  });

  it('reads one box as both lines', () => {
    const box = { left: 10, top: 20, width: 30, height: 18 };
    expect(linesOf([box])).toEqual({ first: box, last: box });
  });

  it('has no lines without boxes', () => {
    expect(linesOf([])).toBeNull();
  });
});

describe('where the card goes', () => {
  const card = { width: 300, height: 120 };

  it('opens below the clicked line, a little left of the click', () => {
    const line = { left: 567, top: 250, width: 800, height: 31 };
    expect(placeCard(line, 637, card, VIEW)).toEqual({ left: 557, top: 289 });
  });

  it('opens above the line when there is no room below', () => {
    const line = { left: 567, top: 650, width: 800, height: 31 };
    expect(placeCard(line, 637, card, VIEW)).toEqual({ left: 557, top: 522 });
  });

  it('stays inside the window', () => {
    const line = { left: 567, top: 250, width: 800, height: 31 };
    expect(placeCard(line, 1270, card, VIEW).left).toBe(1280 - 8 - 300);
  });
});

describe('where a note mark goes', () => {
  const end = { left: 300, top: 400, width: 200, height: 24 };

  it('sits just after a highlight that ends its line', () => {
    expect(placeMark(end, [], VIEW)).toEqual({ left: 503, top: 404 });
  });

  it('sits after the last text on the line, so it covers none', () => {
    const after = [
      { left: 500, top: 400, width: 60, height: 24 },
      { left: 560, top: 402, width: 90, height: 20 },
      { left: 120, top: 430, width: 500, height: 24 },
    ];
    expect(placeMark(end, after, VIEW)).toEqual({ left: 653, top: 404 });
  });

  it('ignores text on the lines below, and boxes with no width', () => {
    const after = [
      { left: 500, top: 400, width: 0, height: 24 },
      { left: 120, top: 430, width: 900, height: 24 },
    ];
    expect(placeMark(end, after, VIEW)).toEqual({ left: 503, top: 404 });
  });

  it('stays inside the window', () => {
    const after = [{ left: 500, top: 400, width: 775, height: 24 }];
    expect(placeMark(end, after, VIEW).left).toBe(1280 - 2 - 12);
  });
});
