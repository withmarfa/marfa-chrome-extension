import { describe, expect, it, vi } from 'vitest';
import type { Change, Edited } from '../lib/edit';
import { LiveEdits, type LiveItem } from '../lib/live-edit';

const ITEM: LiveItem = { id: 'item-1', version: 3, type: 'core.bookmark' };

function answered(version: number, extra: Partial<Edited> = {}): Edited {
  return { version, type: 'core.bookmark', ...extra };
}

describe('changes to a saved page', () => {
  it('sends each change with the version Marfa last answered', async () => {
    const send = vi.fn<(item: LiveItem, change: Change) => Promise<Edited>>((item) =>
      Promise.resolve(answered(item.version + 1)),
    );
    const edits = new LiveEdits(ITEM, send);
    await edits.change({ field: 'tier', tier: 'feed' });
    await edits.change({ field: 'note', note: 'Later' });
    expect(send.mock.calls.map(([item, change]) => [item.version, change.field])).toEqual([
      [3, 'tier'],
      [4, 'note'],
    ]);
    expect(edits.item.version).toBe(5);
  });

  it('sends changes made during a request after it, the latest of each field', async () => {
    let finish: (edited: Edited) => void = () => undefined;
    const send = vi.fn(
      (item: LiveItem, change: Change) =>
        new Promise<Edited>((resolve) => {
          if (change.field === 'note' && change.note === 'R') finish = resolve;
          else resolve(answered(item.version + 1));
        }),
    );
    const edits = new LiveEdits(ITEM, send);
    const first = edits.change({ field: 'note', note: 'R' });
    await vi.waitFor(() => {
      expect(send).toHaveBeenCalledOnce();
    });
    const second = edits.change({ field: 'note', note: 'Re' });
    const third = edits.change({ field: 'note', note: 'Read' });
    finish(answered(4));
    await Promise.all([first, second, third]);
    expect(send.mock.calls.map(([, change]) => change)).toEqual([
      { field: 'note', note: 'R' },
      { field: 'note', note: 'Read' },
    ]);
  });

  it('keeps a change Marfa didn’t take, and sends it with the next one', async () => {
    const send = vi
      .fn<(item: LiveItem, change: Change) => Promise<Edited>>()
      .mockRejectedValueOnce(new Error('unreachable'))
      .mockImplementation((item) => Promise.resolve(answered(item.version + 1)));
    const edits = new LiveEdits(ITEM, send);
    await expect(edits.change({ field: 'tier', tier: 'feed' })).rejects.toThrow('unreachable');
    expect(edits.waiting).toBe(true);
    await edits.change({ field: 'collection', collection: 'c1' });
    expect(send.mock.calls.map(([, change]) => change.field)).toEqual([
      'tier',
      'tier',
      'collection',
    ]);
    expect(edits.waiting).toBe(false);
  });

  it('sends what it kept on Try Again', async () => {
    const send = vi
      .fn<(item: LiveItem, change: Change) => Promise<Edited>>()
      .mockRejectedValueOnce(new Error('unreachable'))
      .mockResolvedValue(answered(4));
    const edits = new LiveEdits(ITEM, send);
    await expect(edits.change({ field: 'tier', tier: 'feed' })).rejects.toThrow();
    await edits.retry();
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]?.[1]).toEqual({ field: 'tier', tier: 'feed' });
  });

  it('joins tag changes it kept with newer ones', async () => {
    const send = vi
      .fn<(item: LiveItem, change: Change) => Promise<Edited>>()
      .mockRejectedValueOnce(new Error('unreachable'))
      .mockResolvedValue(answered(4));
    const edits = new LiveEdits(ITEM, send);
    await expect(
      edits.change({ field: 'tags', add: ['trains', 'night'], remove: ['old'] }),
    ).rejects.toThrow();
    await edits.change({ field: 'tags', add: ['old'], remove: ['night'] });
    expect(send.mock.calls[1]?.[1]).toEqual({
      field: 'tags',
      add: ['trains', 'old'],
      remove: ['night'],
    });
  });

  it('takes the newer value of any other field it kept', async () => {
    const send = vi
      .fn<(item: LiveItem, change: Change) => Promise<Edited>>()
      .mockRejectedValueOnce(new Error('unreachable'))
      .mockResolvedValue(answered(4));
    const edits = new LiveEdits(ITEM, send);
    await expect(edits.change({ field: 'tier', tier: 'feed' })).rejects.toThrow();
    await edits.change({ field: 'tier', tier: 'library' });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]?.[1]).toEqual({ field: 'tier', tier: 'library' });
  });

  it('tells the popup each answer, with what turning Article text off removed', async () => {
    const removed = { body: 'The text' };
    const edited = vi.fn();
    const edits = new LiveEdits(
      ITEM,
      () => Promise.resolve(answered(4, { type: 'core.bookmark', removed })),
      edited,
    );
    await edits.change({ field: 'article', on: false });
    expect(edited).toHaveBeenCalledWith(
      { field: 'article', on: false },
      { version: 4, type: 'core.bookmark', removed },
    );
  });

  it('follows the type Marfa answers', async () => {
    const edits = new LiveEdits(ITEM, () =>
      Promise.resolve({ version: 9, type: 'core.media.article' }),
    );
    await edits.change({ field: 'article', on: true });
    expect(edits.item).toEqual({ id: 'item-1', version: 9, type: 'core.media.article' });
  });
});
