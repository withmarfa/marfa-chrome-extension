import type { HighlightOptions } from './settings';

/** The script WXT builds from `entrypoints/page-highlighter.ts`. */
export const HIGHLIGHTER_SCRIPT = '/page-highlighter.js';
/** Every web page: `*` as a scheme is `http` and `https` alone. */
export const WEB_PAGES = ['*://*/*'];
export const HIGHLIGHTER_ID = 'highlighter';

/** What decides whether the highlighter runs on pages. */
export interface Switches {
  allSites: boolean;
  highlights: HighlightOptions;
  /** The Highlight kind's own switch in Settings, without which the bar can make nothing. */
  highlightKind: boolean;
}

/** Whether the highlighter has anything to do on a page: paint highlights, or offer the bar. */
export function wantsOnPages({ highlights, highlightKind }: Omit<Switches, 'allSites'>): boolean {
  return highlights.showOnPages || (highlights.showBarOnSelection && highlightKind);
}

/** Whether it is registered for every page, which needs access to all sites. */
export function wantsHighlighter(switches: Switches): boolean {
  return switches.allSites && wantsOnPages(switches);
}

export interface RegistrationDeps {
  switches(): Promise<Switches>;
  registered(): Promise<boolean>;
  register(): Promise<void>;
  unregister(): Promise<void>;
  /** Runs the script in the web pages already open, which a registration made now doesn't reach. */
  injectOpen(): Promise<void>;
}

/** Keeps `chrome.scripting`'s registration of the highlighter as the switches want it. */
export class Registration {
  private turn: Promise<unknown> = Promise.resolve();

  constructor(private readonly deps: RegistrationDeps) {}

  /** `injectOpen` also runs it in open pages when it stays registered, as after an update. */
  keep({ injectOpen = false }: { injectOpen?: boolean } = {}): Promise<void> {
    // One at a time: Chrome refuses to register an ID twice, and changes can arrive together.
    const kept = this.turn.then(() => this.apply(injectOpen));
    this.turn = kept.catch(() => undefined);
    return kept;
  }

  private async apply(injectOpen: boolean): Promise<void> {
    const [switches, registered] = await Promise.all([
      this.deps.switches(),
      this.deps.registered(),
    ]);
    const wanted = wantsHighlighter(switches);
    if (wanted && !registered) await this.deps.register();
    if (!wanted && registered) await this.deps.unregister();
    if (wanted && (!registered || injectOpen)) await this.deps.injectOpen();
  }
}
