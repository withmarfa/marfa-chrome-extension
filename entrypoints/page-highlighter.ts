import { browser } from 'wxt/browser';
import { defineUnlistedScript } from 'wxt/utils/define-unlisted-script';
import { Highlighter } from '../lib/highlighter';
import { ask, isToHighlighter } from '../lib/messages';
import { PageRun } from '../lib/page-run';
import { loadOnPage, ON_PAGE_KEYS } from '../lib/settings';
import { uuidv7 } from '../lib/uuid';

const KEY = Symbol.for('marfa-for-chrome.highlighter');

/** `highlightsFromPoint` is newer than TypeScript's DOM types. */
type Registry = HighlightRegistry & {
  highlightsFromPoint?: (x: number, y: number) => { ranges: AbstractRange[] }[];
};

interface Running {
  alive: () => boolean;
  run: PageRun;
}

export default defineUnlistedScript(() => {
  const kept = globalThis as unknown as Record<symbol, Running | undefined>;
  // Chrome clears `runtime.id` in a content script once its extension is updated, reloaded or removed.
  const alive = () => (browser.runtime as { id?: string }).id !== undefined;
  const running = kept[KEY];
  // Injected again into the same page, by a click or the registration: the one already running reads again.
  if (running?.alive() === true) {
    running.run.asked();
    return;
  }
  // Left over from before the extension was updated or reloaded, and cut off from it.
  running?.run.stop();

  const registry: Registry = CSS.highlights;
  const fromPoint = registry.highlightsFromPoint?.bind(registry);
  const highlighter = () =>
    new Highlighter({
      doc: document,
      ask,
      settings: () => loadOnPage(browser.storage.sync),
      newId: () => uuidv7(),
      painter: {
        registry,
        newSet: () => new Highlight(),
        fromPoint,
        caretAt: (x, y) => {
          const caret = document.caretPositionFromPoint(x, y);
          return caret === null ? null : { node: caret.offsetNode, offset: caret.offset };
        },
      },
      now: () => Date.now(),
      alive,
    });
  const run = new PageRun(highlighter, browser.extension.inIncognitoContext);
  kept[KEY] = { alive, run };

  browser.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    if (sender.id !== browser.runtime.id || sender.tab !== undefined) return false;
    if (!isToHighlighter(message)) return false;
    if (message.kind === 'marfa-for-chrome.refresh') run.asked();
    else run.navigated();
    sendResponse(true);
    return false;
  });
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && Object.keys(changes).some((key) => ON_PAGE_KEYS.includes(key))) {
      run.settingsChanged();
    }
  });
});
