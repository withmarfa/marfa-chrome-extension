import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import type { WxtViteConfig } from 'wxt';

type Plugin = Extract<NonNullable<WxtViteConfig['plugins']>[number], { name: string }>;

/** Defuddle's own modules, as CommonJS, which a bundle can shake; its `.` and `./full` entries are whole bundles. */
export const DEFUDDLE_DIST = dirname(createRequire(import.meta.url).resolve('defuddle'));

const REGISTRY = resolve(import.meta.dirname, '../lib/defuddle-extractors.ts');

/**
 * Each text Defuddle 0.19.13 holds that names a host, with what replaces it. A replacement that no longer
 * finds its text fails the build, so an upgrade of Defuddle is read again before it ships.
 */
export const REPLACEMENTS: Record<string, [from: string, to: string][]> = {
  'defuddle.js': [["new URL(src, 'https://example.invalid')", "new URL(src, 'file:///')"]],
  'standardize.js': [
    ["element.querySelectorAll('lite-youtube')", '[]'],
    ['`https://www.youtube.com/embed/${videoId}`', "''"],
  ],
  'markdown.js': [
    ['formatEmbed(`https://www.youtube.com/watch?v=${youtubeMatch[1]}`)', 'formatEmbed(src)'],
    [
      'formatEmbed(`https://x.com/${tweetDirectMatch[1]}/status/${tweetDirectMatch[2]}`)',
      'formatEmbed(src)',
    ],
    ['formatEmbed(`https://x.com/i/status/${tweetEmbedMatch[1]}`)', 'formatEmbed(src)'],
  ],
  'elements/images.js': [
    [
      "textContent.startsWith('http://') ||\n        textContent.startsWith('https://')",
      '/^https?:\\/\\//.test(textContent)',
    ],
  ],
};

export function replaceHosts(file: string, code: string): string {
  let out = code;
  for (const [from, to] of REPLACEMENTS[file] ?? []) {
    const count = out.split(from).length - 1;
    if (count !== 1) throw new Error(`Defuddle's ${file} holds ${String(count)} of: ${from}`);
    out = out.replace(from, () => to);
  }
  return out;
}

/**
 * Builds Defuddle without the extractors that name or call other hosts (`lib/defuddle-extractors.ts` keeps the
 * rest) and without the few lines of its core that name one.
 */
export function defuddleWithoutHosts(): Plugin {
  return {
    name: 'defuddle-without-hosts',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source === './extractor-registry' && importer === join(DEFUDDLE_DIST, 'defuddle.js')) {
        return REGISTRY;
      }
      return null;
    },
    transform(code, id) {
      if (!id.startsWith(`${DEFUDDLE_DIST}/`)) return null;
      const file = id.slice(DEFUDDLE_DIST.length + 1);
      return file in REPLACEMENTS ? { code: replaceHosts(file, code), map: null } : null;
    },
  };
}
