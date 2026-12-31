// What the on-page suites share: selecting as the owner does, reading what the extension draws through its closed
// shadow root, what the page sees painted, and the worker's registration, connection and highlights.
import type { BrowserContext, CDPSession, Page, Worker } from 'playwright';
import type { browser } from 'wxt/browser';
import type { Highlight } from '../lib/highlights.ts';
import { approve, MARFA, openPage, value } from './browser.ts';

declare const chrome: typeof browser;

export async function until<T>(read: () => Promise<T>, done: (value: T) => boolean, ms = 10_000) {
  const end = Date.now() + ms;
  let last = await read();
  while (!done(last) && Date.now() < end) {
    await new Promise((resolve) => setTimeout(resolve, 150));
    last = await read();
  }
  return last;
}

export const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function command(worker: Worker, tabId: number): Promise<void> {
  await worker.evaluate(async (tabId) => {
    const tab = await chrome.tabs.get(tabId);
    const event = chrome.commands.onCommand as unknown as {
      dispatch: (command: string, tab: unknown) => void;
    };
    event.dispatch('highlight-selection', tab);
  }, tabId);
}

/** The range of the `nth` place `words` stand in the body's text, as the page's own script would find it. */
export const RANGE = `(words, nth) => {
  const nodes = [];
  let text = '';
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    nodes.push({ node, start: text.length });
    text += node.nodeValue ?? '';
  }
  let start = -1;
  for (let found = 0; found <= nth; found++) start = text.indexOf(words, start + 1);
  if (start === -1) throw new Error('The page has no “' + words + '”.');
  const end = start + words.length;
  const first = nodes.findLast((each) => each.start <= start);
  const last = nodes.findLast((each) => each.start < end);
  const range = document.createRange();
  range.setStart(first.node, start - first.start);
  range.setEnd(last.node, end - last.start);
  return range;
}`;

export async function select(page: Page, words: string): Promise<void> {
  await page.evaluate(`(() => {
    const range = (${RANGE})(${JSON.stringify(words)}, 0);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  })()`);
}

/** Selects `words` by script, then as the owner does by keys: the end moved on a character and back. */
export async function selectByKeys(page: Page, words: string): Promise<void> {
  await select(page, words);
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowLeft');
}

/** Selects as the owner does: a press, a drag and a release. */
export async function drag(page: Page, words: string): Promise<void> {
  const rects = await rectsOf(page, words);
  const first = rects[0];
  const last = rects[rects.length - 1];
  if (first === undefined || last === undefined) throw new Error(`No “${words}” to drag over.`);
  await page.mouse.move(first.left + 1, first.top + first.height / 2);
  await page.mouse.down();
  await page.mouse.move(last.right - 1, last.top + last.height / 2, { steps: 8 });
  await page.mouse.up();
}

export async function rectsOf(page: Page, words: string): Promise<DOMRect[]> {
  return page.evaluate<DOMRect[]>(`(() => {
    const range = (${RANGE})(${JSON.stringify(words)}, 0);
    return Array.from(range.getClientRects()).map((rect) => rect.toJSON());
  })()`);
}

/** The page's characters, spaces aside, whose glyph boxes meet `box`. */
export async function textUnder(
  page: Page,
  box: { x: number; y: number; width: number; height: number },
): Promise<string> {
  return page.evaluate((box) => {
    const meets = (rect: DOMRect) =>
      rect.width > 0 &&
      rect.left < box.x + box.width &&
      rect.right > box.x &&
      rect.top < box.y + box.height &&
      rect.bottom > box.y;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let under = '';
    for (let node = walker.nextNode(); node instanceof Text; node = walker.nextNode()) {
      range.selectNodeContents(node);
      if (!Array.from(range.getClientRects()).some(meets)) continue;
      for (let at = 0; at < node.length; at++) {
        range.setStart(node, at);
        range.setEnd(node, at + 1);
        const char = range.toString();
        if (/\S/.test(char) && Array.from(range.getClientRects()).some(meets)) under += char;
      }
    }
    return under;
  }, box);
}

/** Clicks the middle of the first line of `words`. */
export async function clickWords(page: Page, words: string): Promise<void> {
  const [first] = await rectsOf(page, words);
  if (first === undefined) throw new Error(`No “${words}” to click.`);
  await page.mouse.click(first.left + Math.min(first.width / 2, 40), first.top + first.height / 2);
}

/** What the page's own script sees painted: each color the extension registered, with the text of each range. */
export async function paints(page: Page): Promise<Record<string, string[]>> {
  return page.evaluate(() => {
    const found: Record<string, string[]> = {};
    CSS.highlights.forEach((highlight, name) => {
      if (!name.startsWith('marfa-for-chrome-')) return;
      const texts: string[] = [];
      highlight.forEach((range) => {
        texts.push((range as Range).toString());
      });
      found[name.slice('marfa-for-chrome-'.length)] = texts;
    });
    return found;
  });
}

export const painted = (all: Record<string, string[]>, color: string, words: string) =>
  all[color]?.includes(words) === true;
export const nothingPainted = (all: Record<string, string[]>) =>
  Object.values(all).every((texts) => texts.length === 0);

interface DomNode {
  nodeId: number;
  nodeType: number;
  localName: string;
  nodeValue: string;
  attributes?: string[];
  children?: DomNode[];
  shadowRoots?: DomNode[];
}

export interface Part {
  node: number;
  tag: string;
  attrs: Record<string, string>;
  text: string;
  box: { x: number; y: number; width: number; height: number } | null;
}

/** Reads what the extension draws, through its closed shadow root, as DevTools can. */
export async function withUi<T>(page: Page, use: (parts: Part[], cdp: CDPSession) => Promise<T>) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { root } = (await cdp.send('DOM.getDocument', { depth: -1, pierce: true })) as {
      root: DomNode;
    };
    const hosts: DomNode[] = [];
    const findHosts = (node: DomNode) => {
      if (node.localName === 'marfa-for-chrome') hosts.push(node);
      for (const child of node.children ?? []) findHosts(child);
    };
    findHosts(root);
    const textOf = (node: DomNode): string =>
      node.nodeType === 3
        ? node.nodeValue
        : node.localName === 'style'
          ? ''
          : [...(node.children ?? [])].map(textOf).join('');
    const parts: Part[] = [];
    const walk = async (node: DomNode) => {
      if (node.nodeType === 1 && node.localName !== 'style') {
        const attrs: Record<string, string> = {};
        const list = node.attributes ?? [];
        for (let at = 0; at + 1 < list.length; at += 2) attrs[list[at] ?? ''] = list[at + 1] ?? '';
        let box: Part['box'] = null;
        try {
          const { quads } = await cdp.send('DOM.getContentQuads', { nodeId: node.nodeId });
          const quad = quads[0];
          if (quad !== undefined) {
            const xs = [quad[0] ?? 0, quad[2] ?? 0, quad[4] ?? 0, quad[6] ?? 0];
            const ys = [quad[1] ?? 0, quad[3] ?? 0, quad[5] ?? 0, quad[7] ?? 0];
            box = {
              x: Math.min(...xs),
              y: Math.min(...ys),
              width: Math.max(...xs) - Math.min(...xs),
              height: Math.max(...ys) - Math.min(...ys),
            };
          }
        } catch {
          // Not rendered.
        }
        parts.push({
          node: node.nodeId,
          tag: node.localName,
          attrs,
          text: textOf(node).trim(),
          box,
        });
      }
      for (const child of [...(node.children ?? []), ...(node.shadowRoots ?? [])]) {
        await walk(child);
      }
    };
    for (const host of hosts) for (const shadow of host.shadowRoots ?? []) await walk(shadow);
    return await use(parts, cdp);
  } finally {
    await cdp.detach();
  }
}

export const partsOf = (page: Page) => withUi(page, (parts) => Promise.resolve(parts));
export type Match = (part: Part) => boolean;
export const classed =
  (name: string): Match =>
  (part) =>
    part.attrs.class?.split(' ').includes(name) === true;
export const labelled =
  (label: string): Match =>
  (part) =>
    part.attrs['aria-label'] === label;
export const BAR: Match = (part) => classed('bar')(part) && part.attrs['data-state'] === 'choose';
export const SAVED: Match = (part) => classed('bar')(part) && part.text === 'Saved';
export const CARD: Match = (part) => part.attrs.role === 'dialog';
export const NOTE: Match = (part) => part.tag === 'textarea';
export const MARK = labelled('Show Note');
export const SAY: Match = (part) => part.attrs.role === 'status' && classed('say')(part);
export const inCard =
  (label: string): Match =>
  (part) =>
    part.attrs.role === 'radio' && part.attrs['aria-label'] === label;
export const inBar =
  (label: string): Match =>
  (part) =>
    part.attrs['aria-label'] === label && part.attrs.role !== 'radio';

export async function partOf(page: Page, match: Match): Promise<Part | null> {
  return (await partsOf(page)).find(match) ?? null;
}

export async function waitPart(page: Page, match: Match, ms = 10_000): Promise<Part | null> {
  return until(
    () => partOf(page, match),
    (part) => part?.box != null,
    ms,
  );
}

/** Whether the part is gone or hidden within `ms`. */
export async function gone(page: Page, match: Match, ms = 5_000): Promise<boolean> {
  const part = await until(
    () => partOf(page, match),
    (part) => part?.box == null,
    ms,
  );
  return part?.box == null;
}

/** Clicks the part once it has stopped moving, as it does on the frame after it is drawn. */
export async function press(page: Page, match: Match): Promise<boolean> {
  let part = await waitPart(page, match);
  for (let tries = 0; part?.box != null && tries < 10; tries++) {
    await pause(50);
    const again = await partOf(page, match);
    if (JSON.stringify(again?.box) === JSON.stringify(part.box)) break;
    part = again;
  }
  if (part?.box == null) return false;
  await page.mouse.click(part.box.x + part.box.width / 2, part.box.y + part.box.height / 2);
  return true;
}

/** Runs `fn` on a part of the extension's own, as `this`, and answers what it returns. */
export async function onPart<T>(page: Page, match: Match, fn: string): Promise<T | null> {
  return withUi(page, async (parts, cdp) => {
    const part = parts.find(match);
    if (part === undefined) return null;
    const { object } = (await cdp.send('DOM.resolveNode', { nodeId: part.node })) as {
      object: { objectId: string };
    };
    const { result } = (await cdp.send('Runtime.callFunctionOn', {
      objectId: object.objectId,
      functionDeclaration: fn,
      returnByValue: true,
    })) as { result: { value: T } };
    return result.value;
  });
}

export const background = (page: Page, match: Match) =>
  onPart<string>(page, match, 'function () { return getComputedStyle(this).backgroundColor; }');
export const noteValue = (page: Page) =>
  onPart<string>(page, NOTE, 'function () { return this.value; }');
export const noteFocused = (page: Page) =>
  onPart<boolean>(page, NOTE, 'function () { return this.getRootNode().activeElement === this; }');
export const checked = async (page: Page) =>
  (await partsOf(page)).find(
    (part) => inCard(part.attrs['aria-label'] ?? '')(part) && part.attrs['aria-checked'] === 'true',
  )?.attrs['aria-label'] ?? null;

/** Whether the highlighter runs in the tab: its mark is in the extension's isolated world. */
export async function running(worker: Worker, tabId: number): Promise<boolean> {
  return worker.evaluate(async (tabId) => {
    const [ran] = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => Symbol.for('marfa-for-chrome.highlighter') in globalThis,
    });
    return ran?.result === true;
  }, tabId);
}

export interface Registered {
  id: string;
  js?: string[];
  matches?: string[];
  runAt?: string;
  allFrames?: boolean;
}

export async function registered(worker: Worker): Promise<Registered[]> {
  return worker.evaluate(() => chrome.scripting.getRegisteredContentScripts());
}

export async function setHighlights(
  worker: Worker,
  change: Record<string, unknown>,
): Promise<void> {
  await worker.evaluate(async (change) => {
    const { highlights } = await chrome.storage.sync.get<{ highlights?: object }>('highlights');
    await chrome.storage.sync.set({ highlights: { ...highlights, ...change } });
  }, change);
}

/**
 * Cuts the worker off from Marfa: for writes alone, or for everything. With `answers`, a write reaches Marfa and its
 * answer waits for the next mode.
 */
export async function cutOff(
  worker: Worker,
  mode: 'none' | 'writes' | 'answers' | 'all',
): Promise<void> {
  await worker.evaluate(
    ({ marfa, mode }) => {
      const scope = globalThis as unknown as { cut?: string };
      if (scope.cut === undefined) {
        const original = globalThis.fetch;
        globalThis.fetch = async (input, init) => {
          const request = input instanceof Request ? input : new Request(input, init);
          const cut = scope.cut === 'all' || (scope.cut === 'writes' && request.method !== 'GET');
          if (cut && request.url.startsWith(marfa)) throw new TypeError('Failed to fetch');
          const write = request.method !== 'GET';
          const response = await original(input, init);
          while (write && scope.cut === 'answers') {
            await new Promise((resolve) => setTimeout(resolve, 50));
          }
          return response;
        };
      }
      scope.cut = mode;
    },
    { marfa: MARFA, mode },
  );
}

export async function savedId(
  opener: Page,
  tabId: number,
  address: string,
): Promise<string | null> {
  const found = await value(opener, { kind: 'lookup', tabId, page: { address, canonical: null } });
  return found.state === 'saved' ? found.page.id : null;
}

export async function highlightsOf(opener: Page, pageId: string | null): Promise<Highlight[]> {
  return pageId === null ? [] : value(opener, { kind: 'highlights', pageId });
}

export async function connect(context: BrowserContext): Promise<void> {
  const page = await openPage(context, 'connect.html');
  await page.locator('#connect:not([hidden])').waitFor();
  await page.fill('#address', new URL(MARFA).host);
  await approve(context, () => page.click('#connect button[type=submit]'), { mayPass: true });
  await page.locator('#connected:not([hidden])').waitFor({ timeout: 20_000 });
  await page.close();
}
