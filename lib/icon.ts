import type { Found } from './lookup';
import { canReadPage } from './page-read';

/** The toolbar icon for a tab: the plain mark, or the mark with a tick when the page is saved. */
export type IconState = 'ready' | 'saved';

export function iconState(found: Pick<Found, 'state'>): IconState {
  return found.state === 'saved' ? 'saved' : 'ready';
}

const SIZES = [16, 32, 48, 128] as const;

/** The `path` for `action.setIcon`: the files in `public/icon/`. */
export function iconPath(state: IconState): Record<string, string> {
  const folder = state === 'saved' ? '/icon/saved/' : '/icon/';
  return Object.fromEntries(SIZES.map((size) => [String(size), `${folder}${String(size)}.png`]));
}

export interface TabIconDeps {
  setIcon: (tabId: number, state: IconState) => Promise<void>;
  /** Whether the extension may look a page up unasked: it has access to all sites and is connected. */
  mayLookUp: () => Promise<boolean>;
  lookUp: (address: string) => Promise<IconState>;
  delayMs?: number;
}

/** How long a tab must stay on a page before it is looked up, so quick switching and redirects ask nothing. */
const DELAY_MS = 600;

/** Keeps each tab's icon: from a save or a lookup, cleared on navigation, and looked up on load only with access. */
export class TabIcons {
  private readonly shown = new Map<number, { address: string; state: IconState }>();
  private readonly waiting = new Map<number, ReturnType<typeof setTimeout>>();
  /** The address each tab is being looked up at, so an answer that arrives after navigation is dropped. */
  private readonly looking = new Map<number, string>();

  constructor(private readonly deps: TabIconDeps) {}

  /** After a save, a Move to Bin or Undo, or the popup's own lookup. */
  show(tabId: number, address: string, state: IconState): Promise<void> {
    this.cancel(tabId);
    this.shown.set(tabId, { address, state });
    return this.deps.setIcon(tabId, state).catch(() => undefined);
  }

  /**
   * The tab began loading a page, or moved within one: the tick belonged to the last page. Chrome keeps a tab's
   * icon on a move within a page, and this worker may have restarted since it set the tick, so it is always cleared.
   */
  navigated(tabId: number): Promise<void> {
    this.cancel(tabId);
    this.shown.delete(tabId);
    return this.deps.setIcon(tabId, 'ready').catch(() => undefined);
  }

  /**
   * The tab finished loading or was activated. Its `url` is known only with access to the page, and an Incognito tab
   * is never looked up unasked.
   */
  visit(tabId: number, { url: address, incognito }: { url?: string; incognito: boolean }): void {
    if (incognito || address === undefined || !canReadPage(address)) return;
    if (this.shown.get(tabId)?.address === address) return;
    this.cancel(tabId);
    this.looking.set(tabId, address);
    this.waiting.set(
      tabId,
      setTimeout(() => {
        this.waiting.delete(tabId);
        void this.look(tabId, address);
      }, this.deps.delayMs ?? DELAY_MS),
    );
  }

  closed(tabId: number): void {
    this.cancel(tabId);
    this.shown.delete(tabId);
  }

  private async look(tabId: number, address: string): Promise<void> {
    try {
      if (!(await this.deps.mayLookUp())) return;
      const state = await this.deps.lookUp(address);
      if (this.looking.get(tabId) !== address) return;
      this.looking.delete(tabId);
      this.shown.set(tabId, { address, state });
      await this.deps.setIcon(tabId, state);
    } catch {
      // An unreachable Marfa or a lapsed sign-in leaves the icon plain; the popup says why.
    }
  }

  private cancel(tabId: number): void {
    clearTimeout(this.waiting.get(tabId));
    this.waiting.delete(tabId);
    this.looking.delete(tabId);
  }
}
