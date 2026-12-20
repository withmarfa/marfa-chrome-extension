import type { Change, Edited } from './edit';

export interface LiveItem {
  id: string;
  version: number;
  type: string;
}

type Field = Change['field'];

interface Sent {
  seq: number;
  change: Change;
}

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

/** What of a change newer changes to its field leave to make, or null when they cover all of it. */
function leftOver(change: Change, newer: Change[]): Change | null {
  if (newer.length === 0) return change;
  if (change.field !== 'tags') return null;
  const touched = new Set(
    newer.flatMap((each) => (each.field === 'tags' ? [...each.add, ...each.remove] : [])),
  );
  const add = change.add.filter((tag) => !touched.has(tag));
  const remove = change.remove.filter((tag) => !touched.has(tag));
  return add.length === 0 && remove.length === 0 ? null : { field: 'tags', add, remove };
}

/**
 * The changes to a saved page, each sent to the worker the moment it is made, which runs one item's edits in turn,
 * so none waits in the popup to be lost when it closes. A change Marfa doesn't take is kept, less what newer changes
 * to the same field already sent, and sent again with the next change or on Try Again.
 */
export class LiveEdits {
  private current: LiveItem;
  private seq = 0;
  private flying = 0;
  /** Every change sent since nothing was last in flight, for a failed one to see what was sent after it. */
  private sent: Sent[] = [];
  private readonly failed = new Map<Field, Sent>();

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

  /** Whether a change is in flight or not taken. */
  get waiting(): boolean {
    return this.flying > 0 || this.failed.size > 0;
  }

  change(change: Change): Promise<void> {
    const kept = this.failed.get(change.field);
    this.failed.delete(change.field);
    const others = this.retry();
    const now = this.one(kept === undefined ? change : joined(kept.change, change));
    return Promise.all([others, now]).then(() => undefined);
  }

  retry(): Promise<void> {
    const kept = [...this.failed.values()];
    this.failed.clear();
    return Promise.all(kept.map(({ change }) => this.one(change))).then(() => undefined);
  }

  private async one(change: Change): Promise<void> {
    const sent = { seq: ++this.seq, change };
    this.sent.push(sent);
    this.flying++;
    try {
      const answer = await this.send(this.current, change);
      this.landed();
      if (answer.version >= this.current.version) {
        this.current = { ...this.current, version: answer.version, type: answer.type };
      }
      this.edited(change, answer);
    } catch (error) {
      const newer = this.sent
        .filter((each) => each.seq > sent.seq && each.change.field === change.field)
        .map((each) => each.change);
      this.landed();
      this.keep(sent.seq, leftOver(change, newer));
      throw error;
    }
  }

  private landed(): void {
    this.flying--;
    if (this.flying === 0) this.sent = [];
  }

  private keep(seq: number, change: Change | null): void {
    if (change === null) return;
    const kept = this.failed.get(change.field);
    if (kept === undefined) this.failed.set(change.field, { seq, change });
    else if (kept.seq < seq)
      this.failed.set(change.field, { seq, change: joined(kept.change, change) });
    else this.failed.set(change.field, { seq: kept.seq, change: joined(change, kept.change) });
  }
}
