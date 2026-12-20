import { glyph, type GlyphName, type Tint } from '../../lib/glyphs';

type Child = Node | string | null | false;

/** An element with its classes, attributes and children; `null` and `false` children are left out. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | boolean> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === false) continue;
    element.setAttribute(name, value === true ? '' : value);
  }
  for (const child of children) if (child !== null && child !== false) element.append(child);
  return element;
}

export function tinted(name: GlyphName, tint: Tint, size: number): HTMLSpanElement {
  const icon = glyph(name, size);
  icon.classList.add(`k-${tint}`);
  return icon;
}

export function row(...children: Child[]): HTMLLIElement {
  return el('li', { class: 'srow' }, ...children);
}

export function nameColumn(name: string, detail: string | null = null): HTMLSpanElement {
  return el(
    'span',
    { class: 'col grow' },
    el('span', { class: 'cut' }, name),
    detail === null ? null : el('span', { class: 'd cut' }, detail),
  );
}

/** The control column of a kind's page, 220 wide, its parts stacked. */
export function controls(...children: Child[]): HTMLDivElement {
  return el('div', { class: 'wide' }, ...children);
}

export function toggle(
  on: boolean,
  label: string,
  change: (on: boolean) => void,
): HTMLButtonElement {
  const button = el('button', {
    type: 'button',
    class: on ? 'switch on' : 'switch',
    role: 'switch',
    'aria-checked': String(on),
    'aria-label': label,
  });
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    const next = button.getAttribute('aria-checked') !== 'true';
    button.setAttribute('aria-checked', String(next));
    button.classList.toggle('on', next);
    change(next);
  });
  return button;
}

export interface Choice {
  value: string;
  label: string;
  separator?: true;
}

/** A pop-up button over Chrome's own menu, so the menu, its keys and VoiceOver are Chrome's. */
export function popUp(
  label: string,
  choices: Choice[],
  value: string,
  change: (value: string) => void,
  icon: HTMLElement | null = null,
): HTMLLabelElement {
  const select = el('select', { 'aria-label': label });
  for (const choice of choices) {
    if (choice.separator) select.append(el('hr'));
    select.append(el('option', { value: choice.value }, choice.label));
  }
  select.value = value;
  const shown = el('span', { class: 'grow cut' }, select.selectedOptions[0]?.label ?? '');
  select.addEventListener('change', () => {
    shown.textContent = select.selectedOptions[0]?.label ?? '';
    change(select.value);
  });
  return el('label', { class: 'pop full' }, icon, shown, glyph('updown', 10), select);
}

/** A setting the owner can't change, greyed with a lock. */
export function locked(text: string, icon: HTMLElement | null = null): HTMLSpanElement {
  const lock = glyph('lock', 11);
  lock.classList.add('lock');
  return el('span', { class: 'locked' }, icon, el('span', { class: 'grow cut' }, text), lock);
}
