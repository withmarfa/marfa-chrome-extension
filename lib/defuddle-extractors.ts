import type { BaseExtractor, ExtractorOptions } from '@defuddle/extractors/_base';
import { ChatGPTExtractor } from '@defuddle/extractors/chatgpt';
import { ClaudeExtractor } from '@defuddle/extractors/claude';
import { DiscourseExtractor } from '@defuddle/extractors/discourse';
import { GeminiExtractor } from '@defuddle/extractors/gemini';
import { GitHubExtractor } from '@defuddle/extractors/github';
import { GmailExtractor } from '@defuddle/extractors/gmail';
import { GrokExtractor } from '@defuddle/extractors/grok';
import { LeetCodeExtractor } from '@defuddle/extractors/leetcode';
import { MastodonExtractor } from '@defuddle/extractors/mastodon';
import { MediumExtractor } from '@defuddle/extractors/medium';
import { NytimesExtractor } from '@defuddle/extractors/nytimes';
import { SubstackExtractor } from '@defuddle/extractors/substack';
import { TwitterExtractor } from '@defuddle/extractors/twitter';
import { WikipediaExtractor } from '@defuddle/extractors/wikipedia';
import { XArticleExtractor } from '@defuddle/extractors/x-article';

type Extractor = new (
  document: Document,
  url: string,
  schemaOrgData?: unknown,
  options?: ExtractorOptions,
) => BaseExtractor;

/**
 * Defuddle's site extractors that read only the page, in Defuddle's own order; `build/defuddle-without-hosts.ts`
 * puts this module in place of Defuddle's registry. The ones left out name or call other hosts.
 */
const MAPPINGS: { patterns: (string | RegExp)[]; extractor: Extractor }[] = [
  { patterns: ['x.com', 'twitter.com'], extractor: XArticleExtractor },
  { patterns: ['twitter.com', /\/x\.com\/.*/], extractor: TwitterExtractor },
  { patterns: ['mail.google.com'], extractor: GmailExtractor },
  { patterns: [/^https?:\/\/chatgpt\.com\/(c|share)\/.*/], extractor: ChatGPTExtractor },
  {
    patterns: ['claude.ai', /^https?:\/\/claude\.ai\/(chat|share)\/.*/],
    extractor: ClaudeExtractor,
  },
  { patterns: [/^https?:\/\/grok\.com\/(chat|share)(\/.*)?$/], extractor: GrokExtractor },
  { patterns: [/^https?:\/\/gemini\.google\.com\/app\/.*/], extractor: GeminiExtractor },
  { patterns: ['github.com', /^https?:\/\/github\.com\/.*/], extractor: GitHubExtractor },
  { patterns: ['medium.com', /\.medium\.com/], extractor: MediumExtractor },
  {
    patterns: [
      /^https?:\/\/substack\.com\/@[^/]+\/note\/.+/,
      /^https?:\/\/substack\.com\/home\/post\/p-\d+/,
      'substack.com',
    ],
    extractor: SubstackExtractor,
  },
  { patterns: ['nytimes.com'], extractor: NytimesExtractor },
  { patterns: ['wikipedia.org'], extractor: WikipediaExtractor },
  { patterns: [/\/@[^/]+\/\d+/], extractor: MastodonExtractor },
  { patterns: [/\/t\/[^/]+\/\d+/], extractor: DiscourseExtractor },
  { patterns: ['leetcode.com'], extractor: LeetCodeExtractor },
];

/** As Defuddle's own registry does, an extractor that throws leaves the page to Defuddle's general reading. */
function find(
  document: Document,
  url: string,
  schemaOrgData: unknown,
  options: ExtractorOptions | undefined,
  fits: (extractor: BaseExtractor) => boolean,
): BaseExtractor | null {
  try {
    const domain = new URL(url).hostname;
    for (const { patterns, extractor } of MAPPINGS) {
      const matches = patterns.some((pattern) =>
        pattern instanceof RegExp ? pattern.test(url) : domain.includes(pattern),
      );
      if (!matches) continue;
      const instance = new extractor(document, url, schemaOrgData, options);
      if (fits(instance)) return instance;
    }
    return null;
  } catch {
    return null;
  }
}

/** The interface Defuddle's `defuddle.js` calls on its registry. */
export const ExtractorRegistry = {
  findExtractor: (d: Document, url: string, schema?: unknown, options?: ExtractorOptions) =>
    find(d, url, schema, options, (e) => e.canExtract()),
  findAsyncExtractor: (): null => null,
  findPreferredAsyncExtractor: (): null => null,
};
