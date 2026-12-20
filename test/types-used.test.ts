import { describe, expect, it } from 'vitest';
import { loadTypesUsed, rememberType } from '../lib/types-used';
import { uuidv7 } from '../lib/uuid';
import { MemoryArea } from './fakes';

function sync() {
  const area = new MemoryArea();
  return {
    area,
    get: async (keys: string[]) =>
      Object.assign({}, ...(await Promise.all(keys.map((key) => area.get(key))))) as Record<
        string,
        unknown
      >,
    set: (items: Record<string, unknown>) => area.set(items),
  };
}

describe('the types pages were saved as', () => {
  it('keeps the newest first, each once, at most eight', async () => {
    const storage = sync();
    for (let at = 0; at < 10; at++) await rememberType(storage, `acme.t${String(at)}`);
    await rememberType(storage, 'acme.t5');
    expect(await loadTypesUsed(storage)).toEqual([
      'acme.t5',
      'acme.t9',
      'acme.t8',
      'acme.t7',
      'acme.t6',
      'acme.t4',
      'acme.t3',
      'acme.t2',
    ]);
  });

  it('reads nothing it can’t trust', async () => {
    const storage = sync();
    await storage.set({ typesUsed: ['core.bookmark', 7, 'Not A Type'] });
    expect(await loadTypesUsed(storage)).toEqual(['core.bookmark']);
    await storage.set({ typesUsed: 'core.bookmark' });
    expect(await loadTypesUsed(storage)).toEqual([]);
  });
});

describe('uuidv7', () => {
  it('holds the time, the version and the variant', () => {
    const id = uuidv7(0x0190_1234_5678, new Uint8Array(10).fill(0xff));
    expect(id).toBe('01901234-5678-7fff-bfff-ffffffffffff');
    expect(uuidv7(1) < uuidv7(2)).toBe(true);
  });
});
