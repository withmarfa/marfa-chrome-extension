import { describe, expect, it } from 'vitest';
import { Serial } from '../lib/serial';

function later() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => (resolve = done));
  return { promise, resolve };
}

describe('Serial', () => {
  it('runs one item’s work in the order it was asked for, one at a time', async () => {
    const serial = new Serial();
    const order: string[] = [];
    const first = later();
    const a = serial.run('item', async () => {
      order.push('a starts');
      await first.promise;
      order.push('a ends');
    });
    const b = serial.run('item', () => {
      order.push('b');
      return Promise.resolve();
    });
    await Promise.resolve();
    expect(order).toEqual(['a starts']);
    first.resolve();
    await Promise.all([a, b]);
    expect(order).toEqual(['a starts', 'a ends', 'b']);
  });

  it('lets other items’ work run alongside', async () => {
    const serial = new Serial();
    const held = later();
    const order: string[] = [];
    const a = serial.run('one', async () => {
      await held.promise;
      order.push('one');
    });
    await serial.run('two', () => {
      order.push('two');
      return Promise.resolve();
    });
    held.resolve();
    await a;
    expect(order).toEqual(['two', 'one']);
  });

  it('goes on after a failure, which only its own caller sees', async () => {
    const serial = new Serial();
    const failed = serial.run('item', () => Promise.reject(new Error('unreachable')));
    const next = serial.run('item', () => Promise.resolve('saved'));
    await expect(failed).rejects.toThrow('unreachable');
    await expect(next).resolves.toBe('saved');
  });
});
