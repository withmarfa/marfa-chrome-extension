import type { TagCount } from './pickers';
import { cleanTags } from './settings';

/** The owner's tags that hold what was typed, those that start with it first, then the most used. */
export function suggestTags(
  owned: TagCount[],
  typed: string,
  chosen: string[],
  most = 6,
): string[] {
  const query = typed.trim().toLowerCase();
  if (query === '') return [];
  const taken = new Set(chosen.map((tag) => tag.toLowerCase()));
  const matches = owned.filter(
    ({ tag }) => tag.toLowerCase().includes(query) && !taken.has(tag.toLowerCase()),
  );
  const starts = ({ tag }: TagCount) => (tag.toLowerCase().startsWith(query) ? 0 : 1);
  return matches
    .sort((a, b) => starts(a) - starts(b) || b.count - a.count)
    .slice(0, most)
    .map(({ tag }) => tag);
}

export function withTags(chosen: string[], typed: string): string[] {
  return cleanTags([...chosen, ...typed.split(',')]);
}

export function tagChange(before: string[], after: string[]): { add: string[]; remove: string[] } {
  return {
    add: after.filter((tag) => !before.includes(tag)),
    remove: before.filter((tag) => !after.includes(tag)),
  };
}
