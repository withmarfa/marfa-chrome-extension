import { createMarkdownContent } from '@defuddle/markdown';
import { PageText, type Quote } from './anchor';

/** Why the page's selection can't become a highlight. */
export type Unselected = 'none' | 'blank' | 'field' | 'editable' | 'frame' | 'too-long';

/** The page's selection, as a highlight anchors it, with its text as Markdown. */
export type Selection = { quote: Quote; text: string } | { quote: null; reason: Unselected };

export const NO_SELECTION: Selection = { quote: null, reason: 'none' };

/** The longest quote a `core.highlight` holds: Marfa's limit for a string field. */
export const MOST_QUOTE = 100_000;

function inField(element: Element | null): boolean {
  if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) {
    return false;
  }
  try {
    return element.selectionStart !== element.selectionEnd;
  } catch {
    return false;
  }
}

function pathFrom(root: Node, node: Node): number[] {
  const path: number[] = [];
  for (let at = node; at !== root;) {
    const parent = at.parentNode;
    if (parent === null) return path;
    path.unshift(Array.prototype.indexOf.call(parent.childNodes, at));
    at = parent;
  }
  return path;
}

function follow(root: Node, path: number[]): Node {
  return path.reduce<Node>((node, index) => node.childNodes[index] ?? node, root);
}

/**
 * The range's contents as Markdown. They are copied into a document with no browsing context first, since an image
 * cloned in the page would load again.
 */
function markdownOf(doc: Document, range: Range, address: string): string {
  const common = range.commonAncestorContainer;
  const root = common.nodeType === Node.ELEMENT_NODE ? common : common.parentNode;
  if (root === null) return '';
  const inert = doc.implementation.createHTMLDocument('');
  const copy = inert.importNode(root, true);
  inert.body.append(copy);
  const copied = inert.createRange();
  copied.setStart(follow(copy, pathFrom(root, range.startContainer)), range.startOffset);
  copied.setEnd(follow(copy, pathFrom(root, range.endContainer)), range.endOffset);
  const box = inert.createElement('div');
  box.append(copied.cloneContents());
  for (const [selector, name] of [
    ['a[href]', 'href'],
    ['img[src]', 'src'],
  ] as const) {
    for (const element of box.querySelectorAll(selector)) {
      const value = element.getAttribute(name) ?? '';
      if (URL.canParse(value, doc.baseURI)) {
        element.setAttribute(name, new URL(value, doc.baseURI).href);
      }
    }
  }
  return createMarkdownContent(box.innerHTML, address).trim();
}

/** Reads the page's selection, in the top frame only: a selection in a frame is the frame's own. */
export function readSelection(doc: Document, address: string): Selection {
  const active = doc.activeElement;
  if (inField(active)) return { quote: null, reason: 'field' };
  // A focused frame holds the selection the owner sees; the page's own may be an older one.
  if (active instanceof HTMLIFrameElement || active?.localName === 'frame') {
    return { quote: null, reason: 'frame' };
  }
  const selection = doc.getSelection();
  const range = selection !== null && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
  if (range === null || range.collapsed) return { quote: null, reason: 'none' };
  const common = range.commonAncestorContainer;
  const element = common instanceof Element ? common : common.parentElement;
  if (element instanceof HTMLElement && element.isContentEditable) {
    return { quote: null, reason: 'editable' };
  }
  const quote = PageText.of(doc.body).describe(range);
  if (quote === null) return { quote: null, reason: 'blank' };
  if (quote.exact.length > MOST_QUOTE) return { quote: null, reason: 'too-long' };
  let text = '';
  try {
    text = markdownOf(doc, range, address);
  } catch {
    // A selection Markdown can't be made of keeps its plain text.
  }
  return { quote, text: text || quote.exact };
}
