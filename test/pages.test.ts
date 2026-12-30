import { describe, expect, it } from 'vitest';
import { follow, type PageOf } from '../lib/pages';

function server(pages: PageOf<number>[]) {
  const asked: [string | undefined, number][] = [];
  return {
    asked,
    read: (cursor: string | undefined, left: number) => {
      asked.push([cursor, left]);
      return Promise.resolve(pages[asked.length - 1] as PageOf<number>);
    },
  };
}

describe('following a list', () => {
  it('reads past a short page and an empty one, to the null cursor', async () => {
    const { asked, read } = server([
      { data: [1], next_cursor: 'a' },
      { data: [], next_cursor: 'b' },
      { data: [2], next_cursor: null },
    ]);
    expect(await follow(10, read)).toEqual([1, 2]);
    expect(asked).toEqual([
      [undefined, 10],
      ['a', 9],
      ['b', 9],
    ]);
  });

  it('stops once it holds as many as were wanted', async () => {
    const { asked, read } = server([{ data: [1, 2, 3], next_cursor: 'a' }]);
    expect(await follow(2, read)).toEqual([1, 2]);
    expect(asked).toHaveLength(1);
  });
});
