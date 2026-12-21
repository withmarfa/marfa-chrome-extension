import { placeBar, type Box, type Size } from './bar';
import { PAINTS } from './highlight-colors';
import { COLORS, type Color } from './settings';

const SVG = 'http://www.w3.org/2000/svg';

const ICONS = {
  mark: [
    '-146.6 -160 293.21 320',
    'M-57.67 -116.56A60 60 0 0 1 57.67 -116.56A12 12 0 0 0 72.1 -108.22A60 60 0 0 1 129.78 -8.33A12 12 0 0 0 129.78 8.33A60 60 0 0 1 72.1 108.22A12 12 0 0 0 57.67 116.56A60 60 0 0 1 -57.67 116.56A12 12 0 0 0 -72.1 108.22A60 60 0 0 1 -129.78 8.33A12 12 0 0 0 -129.78 -8.33A60 60 0 0 1 -72.1 -108.22A12 12 0 0 0 -57.67 -116.56ZM-19 -44A25 25 0 0 0 -44 -19L-44 19A25 25 0 0 0 -19 44L19 44A25 25 0 0 0 44 19L44 -19A25 25 0 0 0 19 -44Z',
  ],
  check: [
    '0 0 25.23 25.03',
    'M9.55 25.03C10.18 25.03 10.67 24.75 11.03 24.21L24.86 2.43C25.14 2.01 25.23 1.67 25.23 1.34C25.23 0.54 24.71 0.00 23.90 0.00C23.32 0.00 22.99 0.20 22.64 0.76L9.49 21.71L2.66 12.77C2.30 12.27 1.93 12.06 1.40 12.06C0.58 12.06 0.00 12.63 0.00 13.44C0.00 13.78 0.14 14.15 0.42 14.51L8.02 24.18C8.47 24.76 8.92 25.03 9.55 25.03Z',
  ],
  comment: [
    '0 0 32.28 30.30',
    'M9.01 30.30C9.73 30.30 10.23 29.92 11.10 29.13L16.17 24.64L25.57 24.64C29.93 24.64 32.28 22.22 32.28 17.93L32.28 6.71C32.28 2.42 29.93 0.00 25.57 0.00L6.71 0.00C2.35 0.00 0.00 2.41 0.00 6.71L0.00 17.93C0.00 22.23 2.35 24.64 6.71 24.64L7.40 24.64L7.40 28.44C7.40 29.58 7.98 30.30 9.01 30.30ZM9.61 27.62L9.61 23.38C9.61 22.58 9.31 22.28 8.51 22.28L6.72 22.28C3.75 22.28 2.35 20.78 2.35 17.93L2.35 6.71C2.35 3.87 3.75 2.37 6.72 2.37L25.56 2.37C28.52 2.37 29.92 3.87 29.92 6.71L29.92 17.93C29.92 20.78 28.52 22.28 25.56 22.28L16.07 22.28C15.27 22.28 14.85 22.40 14.29 22.98ZM8.95 10.19L23.14 10.19C23.64 10.19 24.05 9.79 24.05 9.27C24.05 8.77 23.64 8.39 23.14 8.39L8.95 8.39C8.43 8.39 8.04 8.77 8.04 9.27C8.04 9.79 8.43 10.19 8.95 10.19ZM8.95 16.41L18.51 16.41C19.02 16.41 19.42 16.02 19.42 15.52C19.42 15.01 19.02 14.60 18.51 14.60L8.95 14.60C8.43 14.60 8.04 15.01 8.04 15.52C8.04 16.02 8.43 16.41 8.95 16.41Z',
  ],
  bin: [
    '0 0 28.35 32.61',
    'M9.84 27.89C10.40 27.89 10.76 27.54 10.75 27.03L10.30 11.37C10.28 10.84 9.91 10.51 9.38 10.51C8.84 10.51 8.46 10.85 8.47 11.37L8.92 27.03C8.94 27.56 9.30 27.89 9.84 27.89ZM14.17 27.89C14.74 27.89 15.12 27.54 15.12 27.03L15.12 11.37C15.12 10.86 14.74 10.51 14.17 10.51C13.62 10.51 13.24 10.86 13.24 11.37L13.24 27.03C13.24 27.54 13.62 27.89 14.17 27.89ZM18.53 27.90C19.05 27.90 19.43 27.56 19.44 27.04L19.88 11.38C19.89 10.86 19.53 10.51 18.97 10.51C18.44 10.51 18.07 10.86 18.05 11.37L17.62 27.03C17.60 27.54 17.96 27.90 18.53 27.90ZM7.75 6.70L10.08 6.70L10.08 3.57C10.08 2.73 10.66 2.19 11.54 2.19L16.79 2.19C17.66 2.19 18.24 2.73 18.24 3.57L18.24 6.70L20.58 6.70L20.58 3.42C20.58 1.30 19.20 0.00 16.94 0.00L11.38 0.00C9.13 0.00 7.75 1.30 7.75 3.42ZM1.09 7.86L27.26 7.86C27.87 7.86 28.35 7.36 28.35 6.76C28.35 6.15 27.85 5.66 27.26 5.66L1.09 5.66C0.51 5.66 0.00 6.15 0.00 6.76C0.00 7.37 0.51 7.86 1.09 7.86ZM7.47 32.61L20.89 32.61C22.99 32.61 24.40 31.26 24.51 29.15L25.52 7.59L23.17 7.59L22.19 28.91C22.15 29.79 21.53 30.41 20.66 30.41L7.67 30.41C6.83 30.41 6.20 29.77 6.16 28.91L5.13 7.59L2.83 7.59L3.87 29.17C3.97 31.27 5.35 32.61 7.47 32.61Z',
  ],
} as const;

const NAMES: Record<Color, string> = {
  yellow: 'Yellow',
  blue: 'Blue',
  green: 'Green',
  pink: 'Pink',
  orange: 'Orange',
  purple: 'Purple',
};

/** The design's tokens (`mb-tokens.css`) and frames 14, 16, 17 and 19. */
const STYLE = `
:host { all: initial !important; display: block !important; position: fixed !important; left: 0 !important;
  top: 0 !important; width: 0 !important; height: 0 !important; overflow: visible !important;
  z-index: 2147483647 !important; pointer-events: none !important; color-scheme: light !important; }
:host { --raised: #ffffff; --tx: #1d1d1f; --tx2: #66666b; --line: rgba(0,0,0,.09); --line2: rgba(0,0,0,.15);
  --red: #d70015; --green: #1c7c3c; --hover: rgba(0,0,0,.04); --focus: #4fa3f7;
  --shadow-bar: 0 0 0 .5px rgba(0,0,0,.16), 0 8px 28px rgba(0,0,0,.16);
  --shadow-float: 0 0 0 .5px rgba(0,0,0,.18), 0 16px 40px rgba(0,0,0,.18); }
@media (prefers-color-scheme: dark) {
  :host { color-scheme: dark !important; }
  :host { --raised: #2d2e33; --tx: #f2f2f4; --tx2: #a3a3aa; --line: rgba(255,255,255,.1);
    --line2: rgba(255,255,255,.18); --red: #ff4245; --green: #3ecf6e; --hover: rgba(255,255,255,.05);
    --shadow-bar: 0 0 0 .5px rgba(255,255,255,.18), 0 8px 28px rgba(0,0,0,.5);
    --shadow-float: 0 0 0 .5px rgba(255,255,255,.18), 0 16px 40px rgba(0,0,0,.5); }
}
* { box-sizing: border-box; }
.bar, .card, .marks > button { pointer-events: auto; }
.bar, .card { position: fixed; left: 0; top: 0; background: var(--raised); color: var(--tx);
  font: 13px/18px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; -webkit-font-smoothing: antialiased;
  text-align: left; letter-spacing: normal; text-transform: none; }
.bar { display: flex; align-items: center; gap: 10px; height: 36px; padding: 0 6px 0 11px; border-radius: 18px;
  box-shadow: var(--shadow-bar); white-space: nowrap; transition: opacity 200ms ease; }
.bar.saved { padding: 0 10px 0 11px; }
.bar.problem { padding: 0 14px 0 11px; max-width: 360px; }
.bar.gone { opacity: 0; }
.mark { flex: none; display: block; color: #4fa3f7; }
.rule { flex: none; width: 1px; height: 18px; background: var(--line); }
.swatches { display: inline-flex; align-items: center; gap: 8px; }
button { all: unset; box-sizing: border-box; cursor: default; }
button:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
.swatch { position: relative; flex: none; display: block; width: 18px; height: 18px; border-radius: 50%;
  box-shadow: inset 0 0 0 .5px var(--line2); }
.swatch[aria-checked='true']::after { content: ''; position: absolute; left: 50%; top: 50%; width: 6px; height: 6px;
  margin: -3px 0 0 -3px; border-radius: 50%; background: #fff; box-shadow: 0 0 0 .5px var(--line2); }
.ib { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px;
  border-radius: 6px; color: var(--tx2); }
.ib:hover { background: var(--hover); }
.ib svg { display: block; }
.check { flex: none; display: block; color: var(--green); }
.words { margin-right: 6px; white-space: normal; padding: 9px 0; }
.card { width: 300px; display: flex; flex-direction: column; gap: 10px; padding: 12px; border-radius: 12px;
  box-shadow: var(--shadow-float); }
.row { display: flex; align-items: center; gap: 8px; }
.grow { flex: 1 1 0; }
.delete { color: var(--red); }
textarea { all: unset; box-sizing: border-box; display: block; width: 100%; min-height: 40px; max-height: 200px;
  padding: 7px 9px; border-radius: 7px; background: var(--raised); color: var(--tx);
  box-shadow: inset 0 0 0 1px var(--line2); font: 13px/18px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  white-space: pre-wrap; overflow-wrap: anywhere; overflow-y: auto; resize: none; cursor: text; }
textarea::placeholder { color: var(--tx2); }
textarea:focus-visible { box-shadow: inset 0 0 0 1px var(--focus), 0 0 0 3px rgba(79,163,247,.25); }
.say { display: flex; align-items: baseline; gap: 8px; color: var(--tx2); font-size: 12px; line-height: 16px; }
.say[hidden] { display: none; }
.say button { color: var(--focus); white-space: nowrap; }
.marks > button { position: fixed; left: 0; top: 0; display: block; width: 12px; height: 12px; }
.marks svg { display: block; }
@media (prefers-reduced-motion: reduce) { .bar { transition: none; } }
`;

function icon(name: keyof typeof ICONS, size: number, className?: string): SVGSVGElement {
  const [viewBox, d] = ICONS[name];
  const [, , width = 1, height = 1] = viewBox.split(' ').map(Number);
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute(
    'width',
    String(Math.round(((size * width) / Math.max(width, height)) * 10) / 10),
  );
  svg.setAttribute(
    'height',
    String(Math.round(((size * height) / Math.max(width, height)) * 10) / 10),
  );
  svg.setAttribute('aria-hidden', 'true');
  if (className !== undefined) svg.setAttribute('class', className);
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('fill', 'currentColor');
  path.setAttribute('fill-rule', 'evenodd');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  attributes: Record<string, string> = {},
): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  if (className !== '') made.className = className;
  for (const [name, value] of Object.entries(attributes)) made.setAttribute(name, value);
  return made;
}

function button(className: string, label: string): HTMLButtonElement {
  return element('button', className, { type: 'button', 'aria-label': label, title: label });
}

/** A press from the owner, not from the page's script. */
function pressed(handle: () => void): (event: Event) => void {
  return (event) => {
    if (!event.isTrusted) return;
    handle();
  };
}

export interface BarActions {
  color: (color: Color) => void;
  note: () => void;
}

export interface CardActions {
  color: (color: Color) => void;
  note: (text: string) => void;
  delete: () => void;
}

export interface Said {
  words: string;
  retry?: () => void;
}

/** Where a note mark goes: just after the end of its highlight. */
export interface MarkPlace {
  id: string;
  color: Color;
  left: number;
  top: number;
}

interface Card {
  id: string;
  element: HTMLElement;
  swatches: Map<Color, HTMLButtonElement>;
  note: HTMLTextAreaElement;
  say: HTMLElement;
  place: (size: Size) => { left: number; top: number };
}

const HOST = 'marfa-for-chrome';

/**
 * Everything the extension draws on a page: the bar, the card and the note marks. They live in a closed shadow root
 * on the root element, outside the body whose text highlights anchor in, so the page's styles never reach them and
 * the page's script can't read them. The host is a popover in the top layer, above the page's own dialogs and
 * popovers, and its `:host` rules are `!important`, which outranks even the page's own `!important` and inline
 * styles. They follow the system's appearance, not the page's.
 */
export class OnPage {
  private host: HTMLElement | null = null;
  private root: ShadowRoot | null = null;
  private layer: HTMLElement | null = null;
  private marks: HTMLElement | null = null;
  private bar: HTMLElement | null = null;
  private barPlace: (size: Size) => { left: number; top: number } = () => ({ left: 0, top: 0 });
  private card: Card | null = null;
  private fading: number | null = null;

  constructor(private readonly doc: Document) {}

  /** Whether the event happened inside what the extension draws. */
  holds(event: Event): boolean {
    return this.host !== null && event.composedPath().includes(this.host);
  }

  get barShown(): boolean {
    return this.bar !== null;
  }

  get barChoosing(): boolean {
    return this.bar?.dataset.state === 'choose';
  }

  get cardOpen(): string | null {
    return this.card?.id ?? null;
  }

  showBar(first: Box, last: Box, actions: BarActions): void {
    this.hideBar();
    const bar = element('div', 'bar', { role: 'toolbar', 'aria-label': 'Highlight' });
    bar.dataset.state = 'choose';
    // Pressing the bar must leave the page's selection as it is: it is what the highlight is made from.
    bar.addEventListener('mousedown', (event) => {
      event.preventDefault();
    });
    const swatches = element('span', 'swatches');
    for (const color of COLORS) {
      const swatch = button('swatch', NAMES[color]);
      swatch.style.background = PAINTS[color].swatch;
      swatch.addEventListener(
        'click',
        pressed(() => {
          actions.color(color);
        }),
      );
      swatches.append(swatch);
    }
    const note = button('ib note', 'Add Note');
    note.append(icon('comment', 15));
    note.addEventListener('click', pressed(actions.note));
    bar.append(
      icon('mark', 14, 'mark'),
      element('span', 'rule'),
      swatches,
      element('span', 'rule'),
      note,
    );
    this.barPlace = (size) => placeBar(first, last, size, this.view());
    this.bar = bar;
    this.mount(bar, this.barPlace);
  }

  /** Moves the bar with the selection, as the page scrolls. */
  moveBar(first: Box, last: Box): void {
    if (this.bar === null) return;
    this.barPlace = (size) => placeBar(first, last, size, this.view());
    this.position(this.bar, this.barPlace);
  }

  /** Frame 16: the highlight is saved. The bar fades soon after. */
  showSaved(): void {
    this.replaceBar('saved', [icon('check', 11, 'check'), element('span', 'words')], 'Saved');
  }

  /** The bar says why the highlight wasn't made, then fades. */
  showBarProblem(words: string): void {
    this.replaceBar('problem', [], words);
  }

  hideBar(): void {
    if (this.fading !== null) clearTimeout(this.fading);
    this.fading = null;
    this.bar?.remove();
    this.bar = null;
  }

  openCard(
    id: string,
    state: { color: Color; note: string },
    place: (size: Size) => { left: number; top: number },
    actions: CardActions,
    focusNote: boolean,
  ): void {
    this.closeCard();
    const card = element('div', 'card', { role: 'dialog', 'aria-label': 'Highlight' });
    const row = element('div', 'row');
    const group = element('span', 'swatches', { role: 'radiogroup', 'aria-label': 'Color' });
    const swatches = new Map<Color, HTMLButtonElement>();
    for (const color of COLORS) {
      const swatch = button('swatch', NAMES[color]);
      swatch.setAttribute('role', 'radio');
      swatch.style.background = PAINTS[color].swatch;
      swatch.addEventListener(
        'click',
        pressed(() => {
          if (swatch.getAttribute('aria-checked') !== 'true') actions.color(color);
        }),
      );
      swatches.set(color, swatch);
      group.append(swatch);
    }
    const remove = button('ib delete', 'Delete Highlight');
    remove.append(icon('bin', 14));
    remove.addEventListener('click', pressed(actions.delete));
    row.append(group, element('span', 'grow'), remove);
    const note = element('textarea', '', {
      'aria-label': 'Note',
      placeholder: 'Add a note',
      rows: '1',
    });
    note.value = state.note;
    note.addEventListener('input', (event) => {
      if (!event.isTrusted) return;
      this.fit(note);
      actions.note(note.value);
    });
    const say = element('div', 'say', { role: 'status' });
    say.hidden = true;
    card.append(row, note, say);
    // Keys typed here stop at the card, out of reach of page shortcuts that listen as keys bubble.
    for (const type of ['keydown', 'keyup', 'keypress']) {
      card.addEventListener(type, (event) => {
        event.stopPropagation();
      });
    }
    this.card = { id, element: card, swatches, note, say, place };
    this.setColor(state.color);
    this.mount(card, place);
    this.fit(note);
    this.position(card, place);
    if (focusNote) note.focus({ preventScroll: true });
  }

  moveCard(place: (size: Size) => { left: number; top: number }): void {
    if (this.card === null) return;
    this.card.place = place;
    this.position(this.card.element, place);
  }

  setColor(color: Color): void {
    for (const [each, swatch] of this.card?.swatches ?? []) {
      swatch.setAttribute('aria-checked', String(each === color));
    }
  }

  /** Shows a note changed elsewhere, unless the owner is writing one. */
  setNote(note: string): void {
    const field = this.card?.note;
    if (field === undefined || this.root?.activeElement === field) return;
    field.value = note;
    this.fit(field);
  }

  /** What the card says under the note, or nothing. */
  say(said: Said | null): void {
    const box = this.card?.say;
    if (box === undefined) return;
    box.replaceChildren();
    box.hidden = said === null;
    if (said === null) return;
    const words = element('span', '');
    words.textContent = said.words;
    box.append(words);
    if (said.retry !== undefined) {
      const retry = element('button', '', { type: 'button' });
      retry.textContent = 'Try Again';
      retry.addEventListener('click', pressed(said.retry));
      box.append(retry);
    }
    if (this.card !== null) this.position(this.card.element, this.card.place);
  }

  closeCard(): void {
    this.card?.element.remove();
    this.card = null;
  }

  /** Draws a mark after each highlight with a note; clicking one opens its card. */
  setMarks(places: MarkPlace[], open: (id: string, mark: DOMRect) => void): void {
    if (places.length === 0 && this.marks === null) return;
    const marks = this.marks ?? element('div', 'marks');
    if (this.marks === null) {
      this.marks = marks;
      this.ensure().append(marks);
    }
    const kept = new Map<string, HTMLButtonElement>();
    for (const child of Array.from(marks.children) as HTMLButtonElement[]) {
      kept.set(child.dataset.id ?? '', child);
    }
    const shown = new Set<string>();
    for (const place of places) {
      shown.add(place.id);
      let mark = kept.get(place.id);
      if (mark === undefined) {
        mark = button('', 'Show Note');
        mark.dataset.id = place.id;
        mark.append(icon('comment', 12));
        const opened = mark;
        mark.addEventListener(
          'click',
          pressed(() => {
            open(place.id, opened.getBoundingClientRect());
          }),
        );
        marks.append(mark);
      }
      mark.style.color = `light-dark(${PAINTS[place.color].mark.light}, ${PAINTS[place.color].mark.dark})`;
      mark.style.transform = `translate(${String(Math.round(place.left))}px, ${String(Math.round(place.top))}px)`;
    }
    for (const [id, mark] of kept) if (!shown.has(id)) mark.remove();
  }

  /** Moves the bar and the card to where their places now say. */
  reposition(): void {
    if (this.bar !== null) this.position(this.bar, this.barPlace);
    if (this.card !== null) this.position(this.card.element, this.card.place);
  }

  remove(): void {
    this.hideBar();
    this.host?.remove();
    this.host = null;
    this.root = null;
    this.layer = null;
    this.marks = null;
    this.card = null;
  }

  private view(): Size {
    const root = this.doc.documentElement;
    return { width: root.clientWidth || innerWidth, height: innerHeight };
  }

  private fit(note: HTMLTextAreaElement): void {
    note.style.height = 'auto';
    note.style.height = `${String(note.scrollHeight)}px`;
  }

  private replaceBar(state: string, parts: Element[], words: string): void {
    const bar = this.bar;
    if (bar === null) return;
    const text = parts.find((part) => part.classList.contains('words')) ?? element('span', 'words');
    text.textContent = words;
    bar.dataset.state = state;
    bar.className = `bar ${state}`;
    bar.setAttribute('role', 'status');
    bar.removeAttribute('aria-label');
    bar.replaceChildren(
      icon('mark', 14, 'mark'),
      element('span', 'rule'),
      ...parts.filter((p) => p !== text),
      text,
    );
    this.position(bar, this.barPlace);
    if (this.fading !== null) clearTimeout(this.fading);
    this.fading = window.setTimeout(
      () => {
        bar.classList.add('gone');
        this.fading = window.setTimeout(() => {
          if (this.bar === bar) this.hideBar();
        }, 220);
      },
      state === 'saved' ? 1_400 : 3_000,
    );
  }

  private ensure(): HTMLElement {
    if (this.host === null || this.root === null || this.layer === null) {
      const host = this.doc.createElement(HOST);
      const root = host.attachShadow({ mode: 'closed' });
      const style = this.doc.createElement('style');
      style.textContent = STYLE;
      const layer = element('div', 'layer');
      root.append(style, layer);
      this.host = host;
      this.root = root;
      this.layer = layer;
    }
    // A page that rewrites its root element can take the host out; it goes back on the next use.
    if (!this.host.isConnected) {
      this.doc.documentElement.append(this.host);
      this.raise(this.host);
    }
    return this.layer;
  }

  /** Shows the host last in the top layer, so above what the page put there since. */
  private raise(host: HTMLElement): void {
    host.popover = 'manual';
    host.hidePopover();
    host.showPopover();
  }

  private mount(part: HTMLElement, place: (size: Size) => { left: number; top: number }): void {
    part.style.visibility = 'hidden';
    const layer = this.ensure();
    if (this.host !== null) this.raise(this.host);
    layer.append(part);
    this.position(part, place);
    part.style.visibility = '';
  }

  private position(part: HTMLElement, place: (size: Size) => { left: number; top: number }): void {
    const { left, top } = place({ width: part.offsetWidth, height: part.offsetHeight });
    part.style.transform = `translate(${String(left)}px, ${String(top)}px)`;
  }
}
