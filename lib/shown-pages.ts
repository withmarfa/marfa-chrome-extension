import type { FromTab } from './router';
import { Serial } from './serial';
import type { Area } from './session';

interface Shown {
  document: string;
  /** The page's item ID. */
  page: string;
}

/** Far more than a tab shows, in place and in Chrome's back/forward cache, while a change can still come from one. */
const MOST_SHOWN = 50;

/**
 * The saved pages the worker showed each document in a tab, newest first, by item ID and never by address. Kept in
 * `chrome.storage.session`, since Chrome can stop the worker between showing a page and a change to its highlight.
 */
export class ShownPages {
  private readonly turns = new Serial();

  constructor(private readonly area: Area) {}

  private key(tabId: number): string {
    return `shown.${String(tabId)}`;
  }

  private async inTab(key: string): Promise<Shown[]> {
    return ((await this.area.get(key))[key] as Shown[] | undefined) ?? [];
  }

  async of({ tabId, document }: FromTab): Promise<string[]> {
    const shown = await this.inTab(this.key(tabId));
    return shown.filter((each) => each.document === document).map((each) => each.page);
  }

  add({ tabId, document }: FromTab, page: string): Promise<void> {
    const key = this.key(tabId);
    return this.turns.run(key, async () => {
      const others = (await this.inTab(key)).filter(
        (each) => each.document !== document || each.page !== page,
      );
      await this.area.set({ [key]: [{ document, page }, ...others].slice(0, MOST_SHOWN) });
    });
  }

  drop(tabId: number): Promise<void> {
    const key = this.key(tabId);
    return this.turns.run(key, () => this.area.remove(key));
  }
}
