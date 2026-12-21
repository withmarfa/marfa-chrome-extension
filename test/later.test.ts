import { describe, expect, it } from 'vitest';
import { Later, type Timers } from '../lib/later';

function fakeTimers(): Timers & { fire(): void } {
  const waiting = new Map<number, () => void>();
  let next = 1;
  return {
    set(run) {
      waiting.set(next, run);
      return next++;
    },
    clear(handle) {
      waiting.delete(handle);
    },
    fire() {
      const runs = [...waiting.values()];
      waiting.clear();
      for (const run of runs) run();
    },
  };
}

describe('writing typed settings later', () => {
  it('writes only the last value once typing pauses', async () => {
    const timers = fakeTimers();
    const written: string[] = [];
    const later = new Later(
      (value: string) => {
        written.push(value);
        return Promise.resolve();
      },
      400,
      () => undefined,
      timers,
    );
    later.set('a');
    later.set('ab');
    later.set('abc');
    expect(later.pending).toBe(true);
    timers.fire();
    await later.flush();
    expect(written).toEqual(['abc']);
    expect(later.pending).toBe(false);
  });

  it('writes nothing it was told to drop', async () => {
    const timers = fakeTimers();
    const written: string[] = [];
    const later = new Later(
      (value: string) => {
        written.push(value);
        return Promise.resolve();
      },
      400,
      () => undefined,
      timers,
    );
    later.set('gone');
    later.cancel();
    expect(later.pending).toBe(false);
    timers.fire();
    await later.flush();
    expect(written).toEqual([]);
  });

  it('writes at once when flushed, and never an older value after a newer one', async () => {
    const timers = fakeTimers();
    const written: string[] = [];
    let release: () => void = () => undefined;
    const later = new Later(
      (value: string) =>
        value === 'slow'
          ? new Promise<void>((resolve) => {
              release = () => {
                written.push(value);
                resolve();
              };
            })
          : (written.push(value), Promise.resolve()),
      400,
      () => undefined,
      timers,
    );
    later.set('slow');
    const first = later.flush();
    later.set('fast');
    const second = later.flush();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(written).toEqual([]);
    release();
    await Promise.all([first, second]);
    expect(written).toEqual(['slow', 'fast']);
    timers.fire();
    expect(written).toEqual(['slow', 'fast']);
  });

  it('reports a failed write and keeps writing', async () => {
    const errors: unknown[] = [];
    const written: string[] = [];
    const later = new Later(
      (value: string) =>
        value === 'bad'
          ? Promise.reject(new Error('full'))
          : (written.push(value), Promise.resolve()),
      400,
      (error) => errors.push(error),
      fakeTimers(),
    );
    later.set('bad');
    await later.flush();
    later.set('good');
    await later.flush();
    expect(errors).toHaveLength(1);
    expect(written).toEqual(['good']);
  });
});
