/**
 * What the extension asks for at its first sign-in: write on the types a page, an article, a highlight and
 * an image are saved as by default, collections to choose one or make one, the edges that put an item in a
 * collection and tie a highlight to its page, the owner's username to show who is signed in, and a refresh token.
 */
export const FIRST_SCOPES = [
  'core.bookmark:write',
  'core.media.article:write',
  'core.highlight:write',
  'core.file.image:write',
  'core.collection:write',
  'edge.in-collection:write',
  'edge.excerpt-of:write',
  'profile.username:read',
  'offline_access',
] as const;

export const TYPE_ID = /^[a-z][a-z0-9_-]*(\.[a-z][a-z0-9_-]*)+$/;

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

/**
 * Whether `scope` lets the extension write items of `type`. As Marfa decides it, the type's exact entry wins, then
 * the longest subtree wildcard that covers it (`core.media.*` covers `core.media` too), then `*`; an app's `*` and
 * `content` reach no `app.*` type, and `content` none of Marfa's own.
 */
export function canWrite(scope: string, type: string): boolean {
  const levels = new Map<string, string>();
  for (const entry of scopeList(scope)) {
    const at = entry.lastIndexOf(':');
    if (at <= 0) continue;
    const key = entry.slice(0, at);
    const level = entry.slice(at + 1);
    if (level === 'write' || !levels.has(key)) levels.set(key, level);
  }
  const parts = type.split('.');
  const wildcards = parts.map((_, end) => `${parts.slice(0, parts.length - end).join('.')}.*`);
  const owned = /^app\./.test(type);
  const keys = [
    type,
    ...wildcards,
    ...(owned ? [] : ['*']),
    ...(owned || /^(system|marfa)\./.test(type) ? [] : ['content']),
  ];
  const key = keys.find((name) => levels.has(name));
  return key !== undefined && levels.get(key) === 'write';
}
