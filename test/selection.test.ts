// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { MOST_QUOTE } from '../lib/anchor';
import { readSelection } from '../lib/selection';

const ADDRESS = 'https://example.com/story';

function show(body: string): void {
  document.head.innerHTML = '<base href="https://example.com/">';
  document.body.innerHTML = body;
}

function selectContents(selector: string): void {
  const element = document.querySelector(selector);
  if (element === null) throw new Error(`No ${selector}`);
  const range = document.createRange();
  range.selectNodeContents(element);
  const selection = document.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

afterEach(() => {
  document.getSelection()?.removeAllRanges();
  document.body.innerHTML = '';
});

describe('readSelection', () => {
  it('answers the quote and the selection as Markdown', () => {
    show(
      '<p>Before.</p><div id="picked"><p>Read <a href="/next">the next</a> one.</p><ul><li>One</li><li>Two</li></ul></div>',
    );
    selectContents('#picked');
    const read = readSelection(document, ADDRESS);
    expect(read.quote).toMatchObject({
      exact: 'Read the next one.OneTwo',
      prefix: 'Before.',
      start: 7,
    });
    expect(read.quote === null ? '' : read.text).toBe(
      'Read [the next](https://example.com/next) one.\n\n- One\n- Two',
    );
  });

  it('copies no image into the page to make the Markdown', () => {
    show('<p id="picked">A picture <img src="/a.png" alt="A cat"> of a cat.</p>');
    selectContents('#picked');
    const images = document.images.length;
    const read = readSelection(document, ADDRESS);
    expect(read.quote === null ? '' : read.text).toContain('![A cat](https://example.com/a.png)');
    expect(document.images.length).toBe(images);
  });

  it('says why there is nothing to highlight', () => {
    show(
      '<p id="picked">   </p><input id="field" value="Some words"><div id="edit" contenteditable>Draft</div><iframe id="frame"></iframe>',
    );
    expect(readSelection(document, ADDRESS)).toEqual({ quote: null, reason: 'none' });
    selectContents('#picked');
    expect(readSelection(document, ADDRESS)).toEqual({ quote: null, reason: 'blank' });

    const field = document.querySelector('input');
    field?.focus();
    field?.setSelectionRange(0, 4);
    expect(readSelection(document, ADDRESS)).toEqual({ quote: null, reason: 'field' });
    field?.blur();

    const edit = document.querySelector('#edit');
    Object.defineProperty(edit, 'isContentEditable', { value: true });
    selectContents('#edit');
    expect(readSelection(document, ADDRESS)).toEqual({ quote: null, reason: 'editable' });

    document.getSelection()?.removeAllRanges();
    document.querySelector('iframe')?.focus();
    expect(readSelection(document, ADDRESS)).toEqual({ quote: null, reason: 'frame' });
  });

  it('takes no older selection of the page while a frame has the focus', () => {
    show('<p id="picked">Older words.</p><iframe></iframe>');
    selectContents('#picked');
    document.querySelector('iframe')?.focus();
    expect(readSelection(document, ADDRESS)).toEqual({ quote: null, reason: 'frame' });
  });

  it('refuses a quote longer than Marfa keeps', () => {
    show(`<p id="picked">${'word '.repeat(MOST_QUOTE / 5 + 1)}</p>`);
    selectContents('#picked');
    expect(readSelection(document, ADDRESS)).toEqual({ quote: null, reason: 'too-long' });
  });
});
