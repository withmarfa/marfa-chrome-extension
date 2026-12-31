import type { PillView } from './menu-save';

/** Long enough to read a problem and its hint. */
export const PROBLEM_MS = 5_000;

// Both functions run in the page with `chrome.scripting.executeScript`, which sends only a function's source, so
// each holds everything it uses. They run in the extension's isolated world, whose globals last between
// injections into the same document and which the page can't reach: `findTarget` leaves the element there for
// `drawPill`, and `drawPill` its pill, each marked with the click it belongs to. The highlighter, in the same
// world, draws its own pills there too.

/**
 * Finds what the owner right-clicked, or the selection to highlight, and answers a link's text or an image's alt
 * text. Chrome sends the page no pointer movement while its menu is open, so `:hover` still holds the element under
 * the right-click. Run as soon as the item is clicked, before the save.
 */
export function findTarget(
  kind: 'page' | 'link' | 'image' | 'highlight',
  address: string | null,
  click: string,
): string | null {
  const KEY = Symbol.for('marfa-for-chrome.menu-target');
  let hovered: Element[] = [];
  try {
    hovered = [...document.querySelectorAll(':hover')].reverse();
  } catch {
    // A document that can't match `:hover` leaves the search to the address.
  }
  const matches = (element: Element): boolean => {
    if (kind === 'link') {
      return (
        (element instanceof HTMLAnchorElement || element instanceof HTMLAreaElement) &&
        element.href === address
      );
    }
    return (
      kind === 'image' &&
      element instanceof HTMLImageElement &&
      (element.currentSrc === address || element.src === address)
    );
  };
  let target: Element | Range | null = null;
  if (kind === 'highlight') {
    const selected = getSelection();
    if (selected !== null && selected.rangeCount > 0) target = selected.getRangeAt(0).cloneRange();
  } else if (kind === 'page') {
    target = hovered[0] ?? null;
  } else {
    target =
      hovered.find(matches) ??
      [...document.querySelectorAll(kind === 'link' ? 'a[href], area[href]' : 'img')].find(
        matches,
      ) ??
      null;
  }
  (globalThis as unknown as Record<symbol, unknown>)[KEY] = { click, target };
  if (kind === 'image' && target instanceof HTMLImageElement) return target.alt || null;
  if (kind === 'link' && target instanceof Element) {
    const text =
      target.textContent.trim() ||
      target.getAttribute('aria-label') ||
      target.getAttribute('title');
    return text ? text.slice(0, 2_000) : null;
  }
  return null;
}

/**
 * Draws the pill for `click` above what `findTarget` found for it, or where its last pill was, or at the top of the
 * window, then fades it. It replaces the pill drawn before. It lives in a closed shadow root, so the page's styles
 * never reach it, follows the system appearance, and takes no pointer events.
 */
export function drawPill(view: PillView, click: string): void {
  const KEY = Symbol.for('marfa-for-chrome.menu-target');
  const PILL = Symbol.for('marfa-for-chrome.pill');
  const SVG = 'http://www.w3.org/2000/svg';
  const EDGE = 8;
  const GAP = 8;
  const kept = globalThis as unknown as Record<
    symbol,
    { click: string; target: unknown; host?: Element } | undefined
  >;
  const shown = kept[PILL];
  shown?.host?.remove();
  let target = shown?.click === click ? shown.target : null;
  const found = kept[KEY];
  if (found?.click === click) {
    target = found.target;
    kept[KEY] = undefined;
  }

  const icon = (name: string, viewBox: string, width: number, height: number, d: string) => {
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('class', name);
    svg.setAttribute('viewBox', viewBox);
    svg.setAttribute('width', String(width));
    svg.setAttribute('height', String(height));
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('fill', 'currentColor');
    path.setAttribute('fill-rule', 'evenodd');
    path.setAttribute('d', d);
    svg.append(path);
    return svg;
  };
  const span = (name: string, text = '') => {
    const element = document.createElement('span');
    element.className = name;
    element.textContent = text;
    return element;
  };

  const host = document.createElement('div');
  const set = (properties: Record<string, string>) => {
    for (const [name, value] of Object.entries(properties)) {
      host.style.setProperty(name, value, 'important');
    }
  };
  set({
    all: 'initial',
    display: 'block',
    position: 'fixed',
    'z-index': '2147483647',
    'pointer-events': 'none',
    left: '0px',
    top: '0px',
    visibility: 'hidden',
  });
  const root = host.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = `
.pill { display: flex; align-items: center; gap: 10px; box-sizing: border-box; min-height: 36px; max-width: 360px;
  padding: 0 10px 0 11px; border-radius: 18px; background: #ffffff; color: #1d1d1f;
  box-shadow: 0 0 0 .5px rgba(0,0,0,.16), 0 8px 28px rgba(0,0,0,.16);
  font: 13px/18px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; -webkit-font-smoothing: antialiased; }
.mark { flex: none; color: #4fa3f7; }
.rule { flex: none; width: 1px; height: 18px; background: rgba(0,0,0,.09); }
.check { flex: none; color: #1c7c3c; }
.text { display: flex; flex-direction: column; padding: 9px 0; margin-right: 6px; }
.hint { color: #66666b; font-size: 12px; line-height: 16px; }
@media (prefers-color-scheme: dark) {
  .pill { background: #2d2e33; color: #f2f2f4; box-shadow: 0 0 0 .5px rgba(255,255,255,.18), 0 8px 28px rgba(0,0,0,.5); }
  .rule { background: rgba(255,255,255,.1); }
  .check { color: #3ecf6e; }
  .hint { color: #a3a3aa; }
}`;
  const pill = document.createElement('div');
  pill.className = 'pill';
  pill.append(
    icon(
      'mark',
      '-146.6 -160 293.21 320',
      12.8,
      14,
      'M-57.67 -116.56A60 60 0 0 1 57.67 -116.56A12 12 0 0 0 72.1 -108.22A60 60 0 0 1 129.78 -8.33A12 12 0 0 0 129.78 8.33A60 60 0 0 1 72.1 108.22A12 12 0 0 0 57.67 116.56A60 60 0 0 1 -57.67 116.56A12 12 0 0 0 -72.1 108.22A60 60 0 0 1 -129.78 8.33A12 12 0 0 0 -129.78 -8.33A60 60 0 0 1 -72.1 -108.22A12 12 0 0 0 -57.67 -116.56ZM-19 -44A25 25 0 0 0 -44 -19L-44 19A25 25 0 0 0 -19 44L19 44A25 25 0 0 0 44 19L44 -19A25 25 0 0 0 19 -44Z',
    ),
    span('rule'),
  );
  if (view.saved) {
    pill.append(
      icon(
        'check',
        '0 0 25.23 25.03',
        11,
        11,
        'M9.55 25.03C10.18 25.03 10.67 24.75 11.03 24.21L24.86 2.43C25.14 2.01 25.23 1.67 25.23 1.34C25.23 0.54 24.71 0.00 23.90 0.00C23.32 0.00 22.99 0.20 22.64 0.76L9.49 21.71L2.66 12.77C2.30 12.27 1.93 12.06 1.40 12.06C0.58 12.06 0.00 12.63 0.00 13.44C0.00 13.78 0.14 14.15 0.42 14.51L8.02 24.18C8.47 24.76 8.92 25.03 9.55 25.03Z',
      ),
    );
  }
  const text = document.createElement('div');
  text.className = 'text';
  text.setAttribute('role', 'status');
  text.append(span('words', view.words));
  if (view.hint !== null) text.append(span('hint', view.hint));
  pill.append(text);
  root.append(style, pill);
  document.documentElement.append(host);
  const mine = { click, target, host };
  kept[PILL] = mine;

  const anchor =
    (target instanceof Element && target.isConnected) ||
    (target instanceof Range && target.startContainer.isConnected)
      ? target.getBoundingClientRect()
      : null;
  const size = host.getBoundingClientRect();
  const within = (value: number, most: number) => Math.max(EDGE, Math.min(value, most - EDGE));
  let left = (innerWidth - size.width) / 2;
  let top = 16;
  if (anchor !== null) {
    left = anchor.left + anchor.width / 2 - size.width / 2;
    top = anchor.top - size.height - GAP;
    if (top < EDGE) top = anchor.top + anchor.height + GAP;
    top = within(top, innerHeight - size.height);
  }
  left = within(left, innerWidth - size.width);
  set({ left: `${String(Math.round(left))}px`, top: `${String(Math.round(top))}px` });
  const still =
    typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  set({ visibility: 'visible', opacity: '1', transition: still ? 'none' : 'opacity 200ms ease' });
  setTimeout(() => {
    set({ opacity: '0' });
    setTimeout(() => {
      host.remove();
      if (kept[PILL] === mine) kept[PILL] = undefined;
    }, 250);
  }, view.ms);
}
