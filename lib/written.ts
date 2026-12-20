/** `chrome.storage.local`, as far as `WrittenText` uses it. */
export interface LocalArea {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

const KEY = 'writtenText';
const MOST_ITEMS = 1000;

type Records = [id: string, digest: string][];

/** SHA-256, in hex, of the text fields that hold something, by name. */
async function digestOf(text: Record<string, unknown>): Promise<string | null> {
  const fields = Object.entries(text)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  if (fields.length === 0) return null;
  const bytes = new TextEncoder().encode(JSON.stringify(fields));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function recordsIn(stored: Record<string, unknown>): Records {
  const records = stored[KEY];
  return Array.isArray(records)
    ? records.filter(
        (each): each is [string, string] =>
          Array.isArray(each) && typeof each[0] === 'string' && typeof each[1] === 'string',
      )
    : [];
}

/**
 * The article text the extension last wrote to each item, as a digest, for the newest items it wrote. Text is the
 * extension's to take away only while it is exactly what it wrote; on a computer with no record, it is the owner's.
 */
export class WrittenText {
  private writing: Promise<void> = Promise.resolve();

  constructor(
    private readonly area: LocalArea,
    private readonly most = MOST_ITEMS,
  ) {}

  /** Never fails: a text it couldn't record is only left in place later. */
  record(id: string, text: Record<string, unknown>): Promise<void> {
    // Each write reads what the one before it wrote, or two saves at once would each drop the other's record.
    this.writing = this.writing.then(async () => {
      const digest = await digestOf(text);
      if (digest === null) return;
      const records = recordsIn(await this.area.get(KEY)).filter(([each]) => each !== id);
      records.push([id, digest]);
      await this.area.set({ [KEY]: records.slice(-this.most) });
    });
    this.writing = this.writing.catch(() => undefined);
    return this.writing;
  }

  async isOwn(id: string, text: Record<string, unknown>): Promise<boolean> {
    try {
      const digest = await digestOf(text);
      if (digest === null) return false;
      await this.writing;
      return recordsIn(await this.area.get(KEY)).some(
        ([each, recorded]) => each === id && recorded === digest,
      );
    } catch {
      return false;
    }
  }
}
