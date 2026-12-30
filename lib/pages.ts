export interface PageOf<T> {
  data: T[];
  next_cursor: string | null;
}

/**
 * The first `most` rows of a list. A page can be short, or empty, with more after it (a page ends at 4 MiB), so only
 * a null cursor ends the list.
 */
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
