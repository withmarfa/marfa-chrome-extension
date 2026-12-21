// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { drawPill, findTarget } from '../lib/pill';

let attachShadow: MockInstance<Element['attachShadow']>;
const shadow = () => attachShadow.mock.results.at(-1)?.value as ShadowRoot;

function rect(element: Element, box: { left: number; top: number; width: number; height: number }) {
  element.getBoundingClientRect = () => ({
    ...box,
    x: box.left,
    y: box.top,
    right: box.left + box.width,
    bottom: box.top + box.height,
    toJSON: () => box,
  });
}

beforeEach(() => {
  document.body.innerHTML = `<p>A story with <a href="https://example.org/next">the
    next   story</a> and <img src="https://example.com/a.png" alt="A red dot"></p>
    <a href="https://example.org/next"></a>`;
  Object.defineProperty(window, 'innerWidth', { value: 1000, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
  attachShadow = vi.spyOn(Element.prototype, 'attachShadow');
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const pill of hosts()) pill.remove();
});

/** Every pill host drawn, last last. */
const hosts = () => attachShadow.mock.contexts as HTMLElement[];
const host = () => {
  const last = hosts().at(-1);
  return last?.isConnected ? last : null;
};

describe('what the owner clicked', () => {
  it('is the link with that address, and answers its text', () => {
    expect(findTarget('link', 'https://example.org/next', 'one')).toBe('the\n    next   story');
  });

  it('is the image with that source, and answers its alt text', () => {
    expect(findTarget('image', 'https://example.com/a.png', 'one')).toBe('A red dot');
  });

  it('answers nothing for the page, or for an address the page doesn’t show', () => {
    expect(findTarget('page', null, 'one')).toBeNull();
    expect(findTarget('link', 'https://example.org/elsewhere', 'one')).toBeNull();
  });
});

describe('the pill', () => {
  it('draws Saved in a closed shadow root, out of the page’s styles and pointer', () => {
    drawPill({ saved: true, words: 'Saved', hint: null, ms: 1500 }, 'one');
    const pill = host();
    expect(pill?.parentElement).toBe(document.documentElement);
    expect(pill?.shadowRoot).toBeNull();
    expect(pill?.style.getPropertyValue('pointer-events')).toBe('none');
    expect(pill?.style.getPropertyPriority('all')).toBe('important');
    const root = shadow();
    expect(root.mode).toBe('closed');
    expect(root.querySelector('[role=status]')?.textContent).toBe('Saved');
    expect(root.querySelector('.check')).not.toBeNull();
    expect(root.querySelector('style')?.textContent).toContain('prefers-color-scheme: dark');
  });

  it('shows a problem and its hint, without the tick', () => {
    drawPill(
      {
        saved: false,
        words: 'Can’t get this image',
        hint: 'To save images from other sites, allow access to all sites in Settings.',
        ms: 5000,
      },
      'one',
    );
    const root = shadow();
    expect(root.querySelector('.check')).toBeNull();
    expect(root.querySelector('[role=status]')?.textContent).toBe(
      'Can’t get this imageTo save images from other sites, allow access to all sites in Settings.',
    );
  });

  it('sits above what was clicked, centered on it', () => {
    const image = document.querySelector('img') as HTMLImageElement;
    rect(image, { left: 300, top: 400, width: 200, height: 100 });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 120,
      height: 36,
    } as DOMRect);
    findTarget('image', 'https://example.com/a.png', 'one');
    drawPill({ saved: true, words: 'Saved', hint: null, ms: 1500 }, 'one');
    expect(host()?.style.left).toBe('340px');
    expect(host()?.style.top).toBe('356px');
  });

  it('sits above the selection being highlighted', () => {
    const range = document.createRange();
    range.selectNodeContents(document.querySelector('p') as HTMLParagraphElement);
    getSelection()?.addRange(range);
    const own = Object.getOwnPropertyDescriptor(Range.prototype, 'getBoundingClientRect');
    Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ left: 100, top: 300, width: 400, height: 50 }),
    });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 120,
      height: 36,
    } as DOMRect);
    expect(findTarget('highlight', null, 'one')).toBeNull();
    drawPill({ saved: true, words: 'Saved', hint: null, ms: 1500 }, 'one');
    expect(host()?.style.left).toBe('240px');
    expect(host()?.style.top).toBe('256px');
    if (own === undefined) Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect');
    else Object.defineProperty(Range.prototype, 'getBoundingClientRect', own);
    getSelection()?.removeAllRanges();
  });

  it('stays inside the window, below the target when there is no room above', () => {
    const link = document.querySelector('a') as HTMLAnchorElement;
    rect(link, { left: 960, top: 10, width: 30, height: 20 });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 120,
      height: 36,
    } as DOMRect);
    findTarget('link', 'https://example.org/next', 'one');
    drawPill({ saved: true, words: 'Saved', hint: null, ms: 1500 }, 'one');
    expect(host()?.style.left).toBe('872px');
    expect(host()?.style.top).toBe('38px');
  });

  it('sits at the top of the window when nothing was found', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 120,
      height: 36,
    } as DOMRect);
    findTarget('page', null, 'one');
    drawPill({ saved: true, words: 'Saved', hint: null, ms: 1500 }, 'one');
    expect(host()?.style.left).toBe('440px');
    expect(host()?.style.top).toBe('16px');
  });

  it('fades after its time and leaves the page as it was', async () => {
    drawPill({ saved: true, words: 'Saved', hint: null, ms: 1500 }, 'one');
    await vi.advanceTimersByTimeAsync(1400);
    expect(host()).not.toBeNull();
    await vi.advanceTimersByTimeAsync(1000);
    expect(host()).toBeNull();
  });

  it('replaces a pill still showing', () => {
    drawPill({ saved: false, words: 'Can’t connect to your Marfa', hint: null, ms: 5000 }, 'one');
    drawPill({ saved: true, words: 'Saved', hint: null, ms: 1500 }, 'one');
    expect(hosts().filter((each) => each.isConnected)).toHaveLength(1);
  });

  it('is a built-in div, so the page can’t define its element, and leaves the page’s own elements', () => {
    document.body.insertAdjacentHTML(
      'beforeend',
      '<marfa-for-chrome-pill></marfa-for-chrome-pill>',
    );
    drawPill({ saved: true, words: 'Saved', hint: null, ms: 1500 }, 'one');
    expect(host()).toBeInstanceOf(HTMLDivElement);
    expect(host()?.tagName).toBe('DIV');
    expect(document.querySelector('marfa-for-chrome-pill')).not.toBeNull();
  });

  it('removes the pill it drew before, wherever the page moved it', () => {
    drawPill({ saved: false, words: 'Saving…', hint: null, ms: 60000 }, 'one');
    const first = host();
    document.body.append(first as HTMLElement);
    drawPill({ saved: true, words: 'Saved', hint: null, ms: 1500 }, 'one');
    expect(first?.isConnected).toBe(false);
    expect(hosts().filter((each) => each.isConnected)).toHaveLength(1);
  });

  it('never sits over what an earlier click found', async () => {
    const image = document.querySelector('img') as HTMLImageElement;
    rect(image, { left: 300, top: 400, width: 200, height: 100 });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 120,
      height: 36,
    } as DOMRect);
    findTarget('image', 'https://example.com/a.png', 'one');
    drawPill({ saved: true, words: 'Saved', hint: null, ms: 1500 }, 'one');
    await vi.advanceTimersByTimeAsync(2000);
    drawPill({ saved: true, words: 'Saved', hint: null, ms: 1500 }, 'two');
    expect(host()?.style.top).toBe('16px');
    findTarget('image', 'https://example.com/a.png', 'two');
    drawPill({ saved: true, words: 'Saved', hint: null, ms: 1500 }, 'three');
    expect(host()?.style.top).toBe('16px');
  });

  it('puts the answer where Saving… was, for the same click', () => {
    const image = document.querySelector('img') as HTMLImageElement;
    rect(image, { left: 300, top: 400, width: 200, height: 100 });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 120,
      height: 36,
    } as DOMRect);
    findTarget('image', 'https://example.com/a.png', 'one');
    drawPill({ saved: false, words: 'Saving…', hint: null, ms: 60000 }, 'one');
    drawPill({ saved: true, words: 'Saved', hint: null, ms: 1500 }, 'one');
    expect(host()?.style.top).toBe('356px');
  });
});
