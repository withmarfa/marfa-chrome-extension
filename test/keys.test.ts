// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { focusOf, pressesSave, type KeyPress } from '../lib/keys';

const RETURN: KeyPress = {
  key: 'Enter',
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  isComposing: false,
};

describe('the keys that press Save', () => {
  it('takes Command-Return or Control-Return from anywhere', () => {
    for (const focus of ['text', 'control', 'none'] as const) {
      expect(pressesSave({ ...RETURN, metaKey: true }, focus)).toBe(true);
      expect(pressesSave({ ...RETURN, ctrlKey: true }, focus)).toBe(true);
    }
  });

  it('takes plain Return only when no text field or control has focus', () => {
    expect(pressesSave(RETURN, 'none')).toBe(true);
    expect(pressesSave(RETURN, 'text')).toBe(false);
    expect(pressesSave(RETURN, 'control')).toBe(false);
  });

  it('leaves Return alone while an input method is composing', () => {
    expect(pressesSave({ ...RETURN, metaKey: true, isComposing: true }, 'none')).toBe(false);
    expect(pressesSave({ ...RETURN, isComposing: true }, 'none')).toBe(false);
  });

  it('ignores other keys and Return with Shift or Option', () => {
    expect(pressesSave({ ...RETURN, key: 's', metaKey: true }, 'none')).toBe(false);
    expect(pressesSave({ ...RETURN, shiftKey: true }, 'none')).toBe(false);
    expect(pressesSave({ ...RETURN, altKey: true, metaKey: true }, 'none')).toBe(false);
  });
});

describe('what has focus', () => {
  function made(html: string): Element {
    document.body.innerHTML = html;
    const element = document.body.firstElementChild;
    if (element === null) throw new Error('nothing made');
    return element;
  }

  it('reads text fields', () => {
    expect(focusOf(made('<textarea></textarea>'))).toBe('text');
    expect(focusOf(made('<input>'))).toBe('text');
    expect(focusOf(made('<input type="search">'))).toBe('text');
    expect(focusOf(made('<div contenteditable="true"></div>'))).toBe('text');
  });

  it('reads controls that take Return themselves', () => {
    expect(focusOf(made('<button></button>'))).toBe('control');
    expect(focusOf(made('<select></select>'))).toBe('control');
    expect(focusOf(made('<input type="checkbox">'))).toBe('control');
    expect(focusOf(made('<span role="switch" tabindex="0"></span>'))).toBe('control');
    expect(focusOf(made('<div role="option" tabindex="0"></div>'))).toBe('control');
  });

  it('reads the page itself as nothing', () => {
    expect(focusOf(document.body)).toBe('none');
    expect(focusOf(null)).toBe('none');
    expect(focusOf(made('<div></div>'))).toBe('none');
  });
});
