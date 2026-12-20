import { describe, expect, it } from 'vitest';
import { WrittenText } from '../lib/written';
import { MemoryArea } from './fakes';

const A = '019b2f00-0000-7000-8000-00000000000a';
const B = '019b2f00-0000-7000-8000-00000000000b';
const TEXT = { body: 'Once upon a time.' };

describe('WrittenText', () => {
  it('knows the text it wrote to an item, exactly, and nothing else', async () => {
    const area = new MemoryArea();
    const written = new WrittenText(area);
    await written.record(A, TEXT);
    expect(await written.isOwn(A, TEXT)).toBe(true);
    expect(await written.isOwn(A, { body: 'Once upon a time. ' })).toBe(false);
    expect(await written.isOwn(A, { body: 'Once upon a time!' })).toBe(false);
    expect(await written.isOwn(B, TEXT)).toBe(false);
    expect(await written.isOwn(A, {})).toBe(false);
    expect(await new WrittenText(area).isOwn(A, TEXT)).toBe(true);
    expect(JSON.stringify([...area.items])).not.toContain('Once upon');
  });

  it('keeps only what it last wrote to each item', async () => {
    const written = new WrittenText(new MemoryArea());
    await written.record(A, TEXT);
    await written.record(A, { body: 'Newer text.' });
    expect(await written.isOwn(A, TEXT)).toBe(false);
    expect(await written.isOwn(A, { body: 'Newer text.' })).toBe(true);
  });

  it('keeps the newest items up to its limit, counting a write again as new', async () => {
    const written = new WrittenText(new MemoryArea(), 2);
    const C = '019b2f00-0000-7000-8000-00000000000c';
    await written.record(A, TEXT);
    await written.record(B, TEXT);
    await written.record(A, TEXT);
    await written.record(C, TEXT);
    expect(await written.isOwn(B, TEXT)).toBe(false);
    expect(await written.isOwn(A, TEXT)).toBe(true);
    expect(await written.isOwn(C, TEXT)).toBe(true);
  });

  it('loses no record when two items are written at once', async () => {
    const written = new WrittenText(new MemoryArea());
    await Promise.all([written.record(A, TEXT), written.record(B, TEXT)]);
    expect(await written.isOwn(A, TEXT)).toBe(true);
    expect(await written.isOwn(B, TEXT)).toBe(true);
  });

  it('counts nothing as its own when storage can’t be read, and never fails a write', async () => {
    const broken = {
      get: () => Promise.reject(new Error('no storage')),
      set: () => Promise.reject(new Error('no storage')),
    };
    const written = new WrittenText(broken);
    await expect(written.record(A, TEXT)).resolves.toBeUndefined();
    expect(await written.isOwn(A, TEXT)).toBe(false);
  });
});
