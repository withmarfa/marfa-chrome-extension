/**
 * What the extension asks for at its first sign-in: write on the types a page, an article, a highlight and
 * an image are saved as by default, the edges that put them in a collection and tie a highlight to its page,
 * reading collections to choose one, the owner's username to show who is signed in, and a refresh token.
 */
export const FIRST_SCOPES = [
  'core.bookmark:write',
  'core.media.article:write',
  'core.highlight:write',
  'core.file.image:write',
  'core.collection:read',
  'edge.in-collection:write',
  'edge.excerpt-of:write',
  'profile.username:read',
  'offline_access',
] as const;

const TYPE_ID = /^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_-]*)+$/;

export function scopeList(scope: string): string[] {
  return [...new Set(scope.split(/\s+/).filter(Boolean))];
}

/** The scope to ask for so the extension may write each of `types`, keeping everything already granted. */
export function scopeWithTypes(granted: string, types: readonly string[]): string {
  for (const type of types) {
    if (!TYPE_ID.test(type)) throw new TypeError(`${type} is not a type ID`);
  }
  return scopeList([granted, ...types.map((type) => `${type}:write`)].join(' ')).join(' ');
}
