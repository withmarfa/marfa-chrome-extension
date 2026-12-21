import type { OnPageSettings } from './settings';

/** What runs the highlighter on a page, as far as `PageRun` drives it. */
export interface Runnable {
  start(): Promise<void>;
  refresh(): void;
  navigated(): void;
  settingsChanged(settings: OnPageSettings): void;
  stop(): void;
}

/**
 * Runs the highlighter in its page. In an Incognito tab it starts only when the owner's gesture there asks the
 * worker to paint, and stops again when the tab moves in place, so the page is never read or looked up unasked.
 */
export class PageRun {
  private running: Runnable | null = null;

  constructor(
    private readonly make: () => Runnable,
    private readonly incognito: boolean,
  ) {
    if (!incognito) this.asked();
  }

  /** The worker asked the page to paint: after a save, or the script injected again. */
  asked(): void {
    if (this.running !== null) {
      this.running.refresh();
      return;
    }
    this.running = this.make();
    void this.running.start();
  }

  navigated(): void {
    if (!this.incognito) {
      this.running?.navigated();
      return;
    }
    this.running?.stop();
    this.running = null;
  }

  settingsChanged(settings: OnPageSettings): void {
    this.running?.settingsChanged(settings);
  }

  stop(): void {
    this.running?.stop();
    this.running = null;
  }
}
