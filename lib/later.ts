/** `setTimeout` and `clearTimeout`, which tests replace. */
export interface Timers {
  set(run: () => void, ms: number): number;
  clear(handle: number): void;
}

export const REAL_TIMERS: Timers = {
  set: (run, ms) => window.setTimeout(run, ms),
  clear: (handle) => {
    window.clearTimeout(handle);
  },
};

/**
 * Writes the latest value once changes pause for `ms`, so typing makes one write instead of one a key. Chrome
 * allows `storage.sync` 120 writes a minute and 1,800 an hour.
 */
export class Later<T> {
  private value: { latest: T } | null = null;
  private handle: number | null = null;
  private writing: Promise<void> = Promise.resolve();

  constructor(
    private readonly write: (value: T) => Promise<void>,
    private readonly ms: number,
    private readonly onError: (error: unknown) => void,
    private readonly timers: Timers = REAL_TIMERS,
  ) {}

  get pending(): boolean {
    return this.value !== null;
  }

  set(value: T): void {
    this.value = { latest: value };
    if (this.handle !== null) this.timers.clear(this.handle);
    this.handle = this.timers.set(() => void this.flush(), this.ms);
  }

  /** Drops what waits, unwritten. */
  cancel(): void {
    if (this.handle !== null) this.timers.clear(this.handle);
    this.handle = null;
    this.value = null;
  }

  /** Writes now what waits, and settles once every write so far has. */
  flush(): Promise<void> {
    if (this.handle !== null) this.timers.clear(this.handle);
    this.handle = null;
    const waiting = this.value;
    this.value = null;
    if (waiting !== null) {
      // One write at a time, so an older value never lands after a newer one.
      this.writing = this.writing.then(() => this.write(waiting.latest)).catch(this.onError);
    }
    return this.writing;
  }
}
