/** What the page's selection is, for the bar: text it can highlight, or not. */
export type SelectionKind = 'none' | 'editable' | 'text';

export interface BarConditions {
  saved: boolean;
  showBarOnSelection: boolean;
  highlightKind: boolean;
  selection: SelectionKind;
}

/** The bar shows only for text selected on a saved page, while Settings allow it (frame 14). */
export function showsBar(conditions: BarConditions): boolean {
  return (
    conditions.saved &&
    conditions.showBarOnSelection &&
    conditions.highlightKind &&
    conditions.selection === 'text'
  );
}

function editable(node: Node | null): boolean {
  const element = node?.nodeType === Node.ELEMENT_NODE ? (node as Element) : node?.parentElement;
  const nearest = element?.closest('[contenteditable]');
  return (
    nearest !== null && nearest !== undefined && nearest.getAttribute('contenteditable') !== 'false'
  );
}

function isField(element: Element | null): boolean {
  return (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement
  );
}

export function selectionKind(doc: Document): SelectionKind {
  if (doc.designMode === 'on' || isField(doc.activeElement)) return 'editable';
  const selection = doc.getSelection();
  if (selection === null || selection.rangeCount === 0 || selection.isCollapsed) return 'none';
  if (editable(selection.anchorNode) || editable(selection.focusNode)) return 'editable';
  return /\S/.test(selection.toString()) ? 'text' : 'none';
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

const EDGE = 8;
const GAP = 8;
/** How far left of the click the card starts, as frame 17 draws it. */
const CARD_LEAD = 80;

function within(value: number, size: number, room: number): number {
  return Math.round(Math.max(EDGE, Math.min(value, room - size - EDGE)));
}

function sameLine(box: Box, anchor: Box): boolean {
  const overlap =
    Math.min(box.top + box.height, anchor.top + anchor.height) - Math.max(box.top, anchor.top);
  return overlap > Math.min(box.height, anchor.height) / 2;
}

function lineFrom(boxes: Box[], anchor: Box): Box {
  const line = boxes.filter((box) => sameLine(box, anchor));
  const left = Math.min(...line.map((box) => box.left));
  const top = Math.min(...line.map((box) => box.top));
  const right = Math.max(...line.map((box) => box.left + box.width));
  const bottom = Math.max(...line.map((box) => box.top + box.height));
  return { left, top, width: right - left, height: bottom - top };
}

/** A selection's first and last lines, from its client rects, which split a line at each element. */
export function linesOf(boxes: Box[]): { first: Box; last: Box } | null {
  const [first] = boxes;
  const last = boxes[boxes.length - 1];
  if (first === undefined || last === undefined) return null;
  return { first: lineFrom(boxes, first), last: lineFrom(boxes, last) };
}

/** Above the selection's first line and centered on it, or below its last line when there's no room above. */
export function placeBar(
  first: Box,
  last: Box,
  bar: Size,
  view: Size,
): { left: number; top: number } {
  const above = first.top - GAP - bar.height;
  const line = above >= EDGE ? first : last;
  const top = above >= EDGE ? above : last.top + last.height + GAP;
  return {
    left: within(line.left + line.width / 2 - bar.width / 2, bar.width, view.width),
    top: within(top, bar.height, view.height),
  };
}

/** Below the clicked line, starting a little left of the click, or above the line when there's no room below. */
export function placeCard(
  line: Box,
  x: number,
  card: Size,
  view: Size,
): { left: number; top: number } {
  const below = line.top + line.height + GAP;
  const top = below + card.height <= view.height - EDGE ? below : line.top - GAP - card.height;
  return {
    left: within(x - CARD_LEAD, card.width, view.width),
    top: within(top, card.height, view.height),
  };
}

const MARK = 12;
const MARK_GAP = 3;
const MARK_EDGE = 2;

/**
 * Just after the highlight's last box, or after the last text that follows it on the same line, so the mark
 * covers no text (frame 17). `after` holds the boxes of the text that follows the highlight.
 */
export function placeMark(end: Box, after: Box[], view: Size): { left: number; top: number } {
  const right = Math.max(
    end.left + end.width,
    ...after
      .filter((box) => box.width > 0 && sameLine(box, end))
      .map((box) => box.left + box.width),
  );
  return {
    left: Math.min(right + MARK_GAP, view.width - MARK_EDGE - MARK),
    top: end.top + end.height / 2 - 8,
  };
}
