import type { FromTab } from './router';
import { Serial } from './serial';
import type { Area } from './session';

interface Shown {
  document: string;
  /** Item IDs, newest first. */
  pages: string[];
}

/** Far more pages than a tab moves through while a change made on the first is still on its way. */
const MOST_SHOWN = 10;

/**
 * The saved pages the worker showed the last document in each tab to be shown any, by item ID and never by address.
 * Kept in `chrome.storage.session`, since Chrome can stop the worker between showing a page and a change to its
 * highlight.
 */
export class ShownPages {
  private readonly turns = new Serial();

  constructor(private readonly area: Area) {}

  private key(tabId: number): string {
    return `shown.${String(tabId)}`;
  }

  async of({ tabId, document }: FromTab): Promise<string[]> {
    const key = this.key(tabId);
    const shown = (await this.area.get(key))[key] as Shown | undefined;
    return shown?.document === document ? shown.pages : [];
  }

  /** Another document in the tab takes the place of the one before. */
  add(tab: FromTab, page: string): Promise<void> {
    const key = this.key(tab.tabId);
    return this.turns.run(key, async () => {
      const before = (await this.of(tab)).filter((each) => each !== page);
      const pages = [page, ...before].slice(0, MOST_SHOWN);
      await this.area.set({ [key]: { document: tab.document, pages } satisfies Shown });
    });
  }

  drop(tabId: number): Promise<void> {
    const key = this.key(tabId);
    return this.turns.run(key, () => this.area.remove(key));
  }
}
