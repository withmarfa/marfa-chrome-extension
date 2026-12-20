export interface BudgetOptions {
  /** Passes allowed at once. */
  burst: number;
  /** How often one more pass is allowed. */
  everyMs: number;
  /** Passes that find nothing before the search for missing highlights stops. */
  fruitless: number;
  now: () => number;
}

export const PAINT_BUDGET: Omit<BudgetOptions, 'now'> = { burst: 5, everyMs: 4_000, fruitless: 30 };

/** How often a changing page is read again for its highlights, so the work never runs without end. */
export class RetryBudget {
  private tokens: number;
  private filled: number;
  private misses = 0;

  constructor(private readonly options: BudgetOptions) {
    this.tokens = options.burst;
    this.filled = options.now();
  }

  /** Whether highlights not found yet are still worth looking for. */
  get searching(): boolean {
    return this.misses < this.options.fruitless;
  }

  /** Spends one pass, or answers `false` when none is left for now. */
  take(): boolean {
    const now = this.options.now();
    const earned = Math.floor((now - this.filled) / this.options.everyMs);
    if (earned > 0) {
      this.tokens = Math.min(this.options.burst, this.tokens + earned);
      this.filled += earned * this.options.everyMs;
    }
    if (this.tokens === this.options.burst) this.filled = now;
    if (this.tokens === 0) return false;
    this.tokens--;
    return true;
  }

  foundNothing(): void {
    this.misses++;
  }

  reset(): void {
    this.misses = 0;
    this.tokens = this.options.burst;
    this.filled = this.options.now();
  }
}
