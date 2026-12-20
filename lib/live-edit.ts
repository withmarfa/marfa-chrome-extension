import type { Change, Edited } from './edit';

export interface LiveItem {
  id: string;
  version: number;
  type: string;
}

type Field = Change['field'];

function joined(older: Change, newer: Change): Change {
  if (older.field !== 'tags' || newer.field !== 'tags') return newer;
  return {
    field: 'tags',
    add: [...new Set([...older.add.filter((tag) => !newer.remove.includes(tag)), ...newer.add])],
    remove: [
      ...new Set([...older.remove.filter((tag) => !newer.add.includes(tag)), ...newer.remove]),
    ],
  };
}

/**
 * The changes to a saved page, sent one at a time as they are made, each with the version Marfa last answered.
 * A change Marfa doesn't take is kept, joined with any newer change to the same field, and sent again with the
 * next change or on Try Again.
 */
export class LiveEdits {
  private current: LiveItem;
  private readonly pending = new Map<Field, Change>();
  private chain: Promise<void> = Promise.resolve();

  constructor(
    item: LiveItem,
    private readonly send: (item: LiveItem, change: Change) => Promise<Edited>,
    private readonly edited: (change: Change, answer: Edited) => void = () => undefined,
  ) {
    this.current = { ...item };
  }

  get item(): LiveItem {
    return this.current;
  }

  /** Whether a change is not saved yet. */
  get waiting(): boolean {
    return this.pending.size > 0;
  }

  change(change: Change): Promise<void> {
    const kept = this.pending.get(change.field);
    this.pending.set(change.field, kept === undefined ? change : joined(kept, change));
    return this.flush();
  }

  retry(): Promise<void> {
    return this.flush();
  }

  private flush(): Promise<void> {
    const run = this.chain.then(() => this.drain());
    this.chain = run.catch(() => undefined);
    return run;
  }

  private async drain(): Promise<void> {
    for (const [field, change] of this.pending) {
      this.pending.delete(field);
      try {
        const answer = await this.send(this.current, change);
        this.current = { ...this.current, version: answer.version, type: answer.type };
        this.edited(change, answer);
      } catch (error) {
        const newer = this.pending.get(field);
        this.pending.set(field, newer === undefined ? change : joined(change, newer));
        throw error;
      }
    }
  }
}
