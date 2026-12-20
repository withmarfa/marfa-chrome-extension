export type KeyPress = Pick<
  KeyboardEvent,
  'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'isComposing'
>;

/** Where focus is, as far as Return is concerned. */
export type Focus = 'text' | 'control' | 'none';

const CONTROL_ROLES = new Set(['button', 'switch', 'option', 'listbox', 'combobox', 'menuitem']);

export function focusOf(element: Element | null): Focus {
  if (element === null) return 'none';
  if (element instanceof HTMLTextAreaElement) return 'text';
  if (element instanceof HTMLInputElement) {
    return ['checkbox', 'radio', 'button', 'submit', 'reset'].includes(element.type)
      ? 'control'
      : 'text';
  }
  if (element instanceof HTMLElement && element.isContentEditable) return 'text';
  if (element.getAttribute('contenteditable') === 'true') return 'text';
  if (element instanceof HTMLButtonElement || element instanceof HTMLSelectElement) {
    return 'control';
  }
  if (element instanceof HTMLAnchorElement && element.hasAttribute('href')) return 'control';
  return CONTROL_ROLES.has(element.getAttribute('role') ?? '') ? 'control' : 'none';
}

/** Command-Return (Control-Return off the Mac) presses Save from anywhere; Return only when focus takes no Return. */
export function pressesSave(press: KeyPress, focus: Focus): boolean {
  if (press.key !== 'Enter' || press.isComposing || press.shiftKey || press.altKey) return false;
  if (press.metaKey || press.ctrlKey) return true;
  return focus === 'none';
}
