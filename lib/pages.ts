export interface PageOf<T> {
  data: T[];
  next_cursor: string | null;
}

// A page can be short, or empty, with more after it, as the server also ends one at 4 MiB
// (Marfa 0.0.180), so only a null cursor ends a list.
export async function follow<T>(
  most: number,
  read: (cursor: string | undefined, left: number) => Promise<PageOf<T>>,
): Promise<T[]> {
  const found: T[] = [];
  let cursor: string | undefined;
  do {
    const page = await read(cursor, most - found.length);
    found.push(...page.data);
    cursor = page.next_cursor ?? undefined;
  } while (cursor !== undefined && found.length < most);
  return found.slice(0, most);
}
